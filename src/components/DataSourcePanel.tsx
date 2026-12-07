import React, { useRef, useState } from 'react';
import {
  FileSpreadsheet,
  Upload,
  Table2,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  LogOut,
  Loader2,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import * as XLSX from 'xlsx';
import type { ColumnMapping, LoadedDataset } from '../types/sku';
import {
  matrixToParsedTable,
  parseCsvText,
  parseExcelOrCsvFile,
  type ParsedSheetTable,
} from '../utils/skuAnalyzer';
import {
  extractSpreadsheetId,
  fetchSheetValues,
  fetchSpreadsheetMeta,
  type SpreadsheetMeta,
} from '../services/sheetsApi';

interface DataSourcePanelProps {
  googleUser: User | null;
  needsAuth: boolean;
  isLoggingIn: boolean;
  onGoogleLogin: () => Promise<void>;
  onGoogleLogout: () => Promise<void>;
  getToken: () => string | null;
  onDatasetLoaded: (dataset: LoadedDataset) => void;
  currentDataset: LoadedDataset | null;
  onUpdateMapping: (mapping: ColumnMapping) => void;
  onProceedToTable: () => void;
}

export const DataSourcePanel: React.FC<DataSourcePanelProps> = ({
  googleUser,
  needsAuth,
  isLoggingIn,
  onGoogleLogin,
  onGoogleLogout,
  getToken,
  onDatasetLoaded,
  currentDataset,
  onUpdateMapping,
  onProceedToTable,
}) => {
  const localFileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isLoadingSample, setIsLoadingSample] = useState(false);

  // Multi-sheet workbook cache so user can switch sheet tabs cleanly
  const workbookRef = useRef<{ fileName: string; wb: XLSX.WorkBook } | null>(null);
  const [excelSheets, setExcelSheets] = useState<string[]>([]);
  const [selectedExcelSheet, setSelectedExcelSheet] = useState<string>('');

  // Google Sheets state
  const [sheetUrlInput, setSheetUrlInput] = useState('');
  const [sheetMeta, setSheetMeta] = useState<SpreadsheetMeta | null>(null);
  const [selectedGoogleTab, setSelectedGoogleTab] = useState('');
  const [isLoadingSheets, setIsLoadingSheets] = useState(false);
  const [sheetsError, setSheetsError] = useState<string | null>(null);

  const finalizeParsedTable = (
    parsed: ParsedSheetTable,
    sourceType: 'excel' | 'csv' | 'google_sheets' | 'sample',
    fileName: string,
    extra?: { spreadsheetId?: string; spreadsheetUrl?: string }
  ) => {
    if (parsed.rawRows.length === 0) {
      throw new Error('Không tìm thấy dòng dữ liệu hợp lệ trong bảng tính.');
    }
    onDatasetLoaded({
      source: {
        type: sourceType,
        fileName,
        sheetName: parsed.activeSheet,
        spreadsheetId: extra?.spreadsheetId,
        spreadsheetUrl: extra?.spreadsheetUrl,
        totalRawRows: parsed.rawRows.length,
        importedAt: new Date().toISOString(),
      },
      headers: parsed.headers,
      rawRows: parsed.rawRows,
      mapping: parsed.suggestedMapping,
    });
  };

  const handleFile = async (file: File) => {
    setUploadError(null);
    try {
      const { workbook, parsed } = await parseExcelOrCsvFile(file);
      workbookRef.current = { fileName: file.name, wb: workbook };
      setExcelSheets(parsed.sheetNames);
      setSelectedExcelSheet(parsed.activeSheet);

      const isCsv = file.name.toLowerCase().endsWith('.csv');
      finalizeParsedTable(parsed, isCsv ? 'csv' : 'excel', file.name);
    } catch (err: any) {
      setUploadError(err?.message || 'Không thể đọc file Excel/CSV. Vui lòng kiểm tra định dạng.');
    }
  };

  const handleSwitchExcelSheet = (sheetName: string) => {
    if (!workbookRef.current) return;
    setSelectedExcelSheet(sheetName);
    const sheet = workbookRef.current.wb.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: '',
      blankrows: false,
    });
    const parsed = matrixToParsedTable(
      matrix,
      workbookRef.current.wb.SheetNames,
      sheetName
    );
    finalizeParsedTable(parsed, 'excel', workbookRef.current.fileName);
  };

  const handleLoadSample = async () => {
    setUploadError(null);
    setIsLoadingSample(true);
    try {
      let res = await fetch('/api/sample-dataset');
      if (!res.ok) {
        res = await fetch('/assets/aistudio/S_a___u_n_nh_fb09340e');
      }
      if (!res.ok) {
        throw new Error('Không thể tải dữ liệu mẫu từ máy chủ.');
      }
      const csvText = await res.text();
      const parsed = parseCsvText(csvText, 'Sữa đậu nành (Dữ liệu mẫu)');
      setExcelSheets([]);
      workbookRef.current = null;
      finalizeParsedTable(parsed, 'sample', 'Sữa đậu nành (File mẫu đính kèm)');
    } catch (err: any) {
      setUploadError(err?.message || 'Lỗi khi nạp file mẫu.');
    } finally {
      setIsLoadingSample(false);
    }
  };

  const handleFetchSpreadsheetMeta = async () => {
    setSheetsError(null);
    const id = extractSpreadsheetId(sheetUrlInput);
    if (!id) {
      setSheetsError('Vui lòng dán đường dẫn Google Sheets hợp lệ hoặc Spreadsheet ID.');
      return;
    }
    const token = getToken();
    if (!token) {
      setSheetsError('Vui lòng đăng nhập Google trước khi đọc Google Sheets.');
      return;
    }
    setIsLoadingSheets(true);
    try {
      const meta = await fetchSpreadsheetMeta(id, token);
      setSheetMeta(meta);
      if (meta.sheets.length > 0) {
        setSelectedGoogleTab(meta.sheets[0].title);
      }
    } catch (err: any) {
      setSheetsError(err?.message || 'Không thể truy cập Google Sheet này.');
    } finally {
      setIsLoadingSheets(false);
    }
  };

  const handleImportGoogleTab = async () => {
    if (!sheetMeta || !selectedGoogleTab) return;
    const token = getToken();
    if (!token) {
      setSheetsError('Phiên Google Sheets đã hết hạn, vui lòng đăng nhập lại.');
      return;
    }
    setSheetsError(null);
    setIsLoadingSheets(true);
    try {
      const matrix = await fetchSheetValues(
        sheetMeta.spreadsheetId,
        selectedGoogleTab,
        token
      );
      const parsed = matrixToParsedTable(
        matrix,
        sheetMeta.sheets.map((s) => s.title),
        selectedGoogleTab
      );
      setExcelSheets([]);
      workbookRef.current = null;
      finalizeParsedTable(parsed, 'google_sheets', sheetMeta.title, {
        spreadsheetId: sheetMeta.spreadsheetId,
        spreadsheetUrl: sheetMeta.spreadsheetUrl,
      });
    } catch (err: any) {
      setSheetsError(err?.message || 'Không thể nhập dữ liệu từ tab đã chọn.');
    } finally {
      setIsLoadingSheets(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Intro Heading */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-slate-900">
            Kiểm tra trùng lặp SKU & Đối chiếu thương hiệu trực tuyến
          </h1>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            Nhập danh sách sản phẩm từ file Excel, CSV hoặc Google Sheets. Hệ thống tự động phát hiện SKU trùng lặp, biến thể gần giống và tra cứu Internet để xác minh Brand / Nhà sản xuất trước khi đánh dấu kết quả.
          </p>
        </div>

        {currentDataset && (
          <button
            type="button"
            onClick={onProceedToTable}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            <span>Mở bảng đối chiếu ({currentDataset.rawRows.length} dòng)</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* 2-Column Equal-Height Source Split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Left: Excel / CSV / Sample */}
        <section className="bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <FileSpreadsheet className="w-5 h-5 text-blue-700" aria-hidden="true" />
                <h2 className="text-base font-semibold text-slate-900">
                  Nhập từ file Excel hoặc CSV
                </h2>
              </div>
              <span className="text-xs text-slate-500 font-mono">.xlsx · .xls · .csv</span>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const file = e.dataTransfer.files?.[0];
                if (file) handleFile(file);
              }}
              className={`border border-dashed rounded-lg p-6 text-center transition-colors ${
                isDragging
                  ? 'border-blue-600 bg-blue-50/60'
                  : 'border-slate-300 bg-slate-50/60 hover:border-slate-400'
              }`}
            >
              <Upload className="w-7 h-7 text-slate-400 mx-auto" aria-hidden="true" />
              <p className="mt-2.5 text-sm font-medium text-slate-800">
                Kéo thả file Excel / CSV vào đây
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Tự động nhận diện dòng tiêu đề, cột SKU và bỏ qua phần ghi chú bộ lọc cuối file
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => localFileInputRef.current?.click()}
                  className="px-4 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Chọn file từ máy tính
                </button>
                <button
                  type="button"
                  onClick={handleLoadSample}
                  disabled={isLoadingSample}
                  className="px-4 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isLoadingSample
                    ? 'Đang nạp mẫu...'
                    : 'Nạp file mẫu Sữa đậu nành (Master SKU)'}
                </button>
              </div>
              <input
                ref={localFileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFile(file);
                  e.target.value = '';
                }}
              />
            </div>

            {excelSheets.length > 1 && (
              <div className="flex items-center gap-3 pt-1">
                <label
                  htmlFor="excel-sheet-select"
                  className="text-xs font-medium text-slate-700 shrink-0"
                >
                  Chọn sheet:
                </label>
                <select
                  id="excel-sheet-select"
                  value={selectedExcelSheet}
                  onChange={(e) => handleSwitchExcelSheet(e.target.value)}
                  className="flex-1 h-9 px-3 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
                >
                  {excelSheets.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {uploadError && (
              <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{uploadError}</span>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 text-xs text-slate-500">
            Hỗ trợ định dạng cột SKU gộp kiểu <span className="font-mono text-slate-700">Ngành hàng Brand (NSX) Tên SP Dung tích</span> hoặc tách cột Brand / NSX riêng.
          </div>
        </section>

        {/* Right: Google Sheets Integration */}
        <section className="bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Table2 className="w-5 h-5 text-emerald-700" aria-hidden="true" />
                <h2 className="text-base font-semibold text-slate-900">
                  Kết nối Google Sheets
                </h2>
              </div>
              {googleUser && !needsAuth && (
                <div className="flex items-center gap-2 text-xs text-slate-600">
                  <span className="truncate max-w-[160px]">{googleUser.email}</span>
                  <button
                    type="button"
                    onClick={onGoogleLogout}
                    className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                    title="Đăng xuất Google"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {needsAuth ? (
              <div className="border border-slate-200 bg-slate-50 rounded-lg p-6 text-center space-y-3">
                <p className="text-sm text-slate-700">
                  Đăng nhập bằng tài khoản Google để đọc dữ liệu từ Google Sheets và ghi cột đánh dấu trực tiếp.
                </p>
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={onGoogleLogin}
                    disabled={isLoggingIn}
                    className="gsi-material-button"
                  >
                    <div className="gsi-material-button-state" />
                    <div className="gsi-material-button-content-wrapper">
                      <div className="gsi-material-button-icon">
                        <svg
                          version="1.1"
                          xmlns="http://www.w3.org/2000/svg"
                          viewBox="0 0 48 48"
                          style={{ display: 'block' }}
                        >
                          <path
                            fill="#EA4335"
                            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                          />
                          <path
                            fill="#4285F4"
                            d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                          />
                          <path
                            fill="#34A853"
                            d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                          />
                          <path fill="none" d="M0 0h48v48H0z" />
                        </svg>
                      </div>
                      <span className="gsi-material-button-contents">
                        {isLoggingIn ? 'Đang kết nối...' : 'Sign in with Google'}
                      </span>
                    </div>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="gsheet-url-input"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Đường dẫn Google Sheets hoặc Spreadsheet ID
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="gsheet-url-input"
                      type="text"
                      value={sheetUrlInput}
                      onChange={(e) => setSheetUrlInput(e.target.value)}
                      placeholder="https://docs.google.com/spreadsheets/d/..."
                      className="flex-1 h-10 px-3 text-xs bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-700"
                    />
                    <button
                      type="button"
                      onClick={handleFetchSpreadsheetMeta}
                      disabled={isLoadingSheets || !sheetUrlInput.trim()}
                      className="px-4 h-10 text-xs font-semibold text-slate-900 bg-slate-100 border border-slate-300 rounded-md hover:bg-slate-200 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      {isLoadingSheets ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        'Đọc danh sách Tab'
                      )}
                    </button>
                  </div>
                </div>

                {sheetMeta && (
                  <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-3">
                    <div className="text-xs">
                      <span className="text-slate-500">Bảng tính:</span>{' '}
                      <span className="font-semibold text-slate-900">{sheetMeta.title}</span>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <select
                        value={selectedGoogleTab}
                        onChange={(e) => setSelectedGoogleTab(e.target.value)}
                        aria-label="Chọn Tab trong Google Sheet"
                        className="flex-1 h-9 px-3 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
                      >
                        {sheetMeta.sheets.map((s) => (
                          <option key={s.sheetId} value={s.title}>
                            {s.title} ({s.rowCount} dòng)
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handleImportGoogleTab}
                        disabled={isLoadingSheets}
                        className="px-4 h-9 text-xs font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        Nạp dữ liệu từ Tab này
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {sheetsError && (
              <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{sheetsError}</span>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 text-xs text-slate-500">
            Cho phép đọc trực tiếp trang tính của bạn và tạo trang tính mới hoặc ghi thêm cột đánh dấu sau khi xác nhận.
          </div>
        </section>
      </div>

      {/* Column Mapping Section once dataset is loaded */}
      {currentDataset && (
        <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-700" aria-hidden="true" />
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Đã nạp {currentDataset.rawRows.length} dòng từ {currentDataset.source.fileName}
                </h3>
                <p className="text-xs text-slate-500">
                  Xác nhận ánh xạ cột dữ liệu trước khi kiểm tra trùng lặp và đối chiếu Internet
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onProceedToTable}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>Bắt đầu kiểm tra trong Bảng đối chiếu</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-slate-100">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Cột chứa tên / mô tả SKU (bắt buộc)
              </label>
              <select
                value={currentDataset.mapping.skuColumn}
                onChange={(e) =>
                  onUpdateMapping({ ...currentDataset.mapping, skuColumn: e.target.value })
                }
                className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
              >
                {currentDataset.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Cột Thương hiệu / Brand (nếu tách riêng)
              </label>
              <select
                value={currentDataset.mapping.brandColumn}
                onChange={(e) =>
                  onUpdateMapping({ ...currentDataset.mapping, brandColumn: e.target.value })
                }
                className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
              >
                <option value="">Tự tách từ chuỗi SKU</option>
                {currentDataset.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Cột Nhà sản xuất / Manufacturer (nếu tách riêng)
              </label>
              <select
                value={currentDataset.mapping.manufacturerColumn}
                onChange={(e) =>
                  onUpdateMapping({
                    ...currentDataset.mapping,
                    manufacturerColumn: e.target.value,
                  })
                }
                className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
              >
                <option value="">Tự tách từ chuỗi SKU</option>
                {currentDataset.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Cột Mã Barcode (tùy chọn)
              </label>
              <select
                value={currentDataset.mapping.barcodeColumn}
                onChange={(e) =>
                  onUpdateMapping({
                    ...currentDataset.mapping,
                    barcodeColumn: e.target.value,
                  })
                }
                className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
              >
                <option value="">Không sử dụng</option>
                {currentDataset.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Cột Format (kiểm tra trống nếu không N/A)
              </label>
              <select
                value={currentDataset.mapping.formatColumn}
                onChange={(e) =>
                  onUpdateMapping({
                    ...currentDataset.mapping,
                    formatColumn: e.target.value,
                  })
                }
                className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
              >
                <option value="">Không kiểm tra</option>
                {currentDataset.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Cột Benefit (kiểm tra trống nếu không N/A)
              </label>
              <select
                value={currentDataset.mapping.benefitColumn}
                onChange={(e) =>
                  onUpdateMapping({
                    ...currentDataset.mapping,
                    benefitColumn: e.target.value,
                  })
                }
                className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
              >
                <option value="">Không kiểm tra</option>
                {currentDataset.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Cột Ngành hàng / Sub-class (tùy chọn)
              </label>
              <select
                value={currentDataset.mapping.categoryColumn}
                onChange={(e) =>
                  onUpdateMapping({
                    ...currentDataset.mapping,
                    categoryColumn: e.target.value,
                  })
                }
                className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
              >
                <option value="">Tự tách từ chuỗi SKU</option>
                {currentDataset.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Cột Hình ảnh sản phẩm (tùy chọn)
              </label>
              <select
                value={currentDataset.mapping.imageColumn}
                onChange={(e) =>
                  onUpdateMapping({
                    ...currentDataset.mapping,
                    imageColumn: e.target.value,
                  })
                }
                className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
              >
                <option value="">Không sử dụng</option>
                {currentDataset.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Cột Trạng thái (Chuẩn hóa / Thiếu thông tin)
              </label>
              <select
                value={currentDataset.mapping.statusColumn || ''}
                onChange={(e) =>
                  onUpdateMapping({
                    ...currentDataset.mapping,
                    statusColumn: e.target.value,
                  })
                }
                className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
              >
                <option value="">Không có (Kiểm tra tất cả dòng)</option>
                {currentDataset.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};

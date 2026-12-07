import React, { useState } from 'react';
import {
  Download,
  Table2,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import type { AuditedRow, LoadedDataset } from '../types/sku';
import {
  AUDIT_EXPORT_HEADERS,
  buildAuditExportValues,
  exportMarkedExcel,
} from '../utils/skuAnalyzer';
import {
  createAuditedSpreadsheet,
  writeAuditColumnsToSheet,
} from '../services/sheetsApi';
import { ConfirmModal } from './ConfirmModal';

interface ExportPanelProps {
  dataset: LoadedDataset;
  rows: AuditedRow[];
  needsAuth: boolean;
  onGoogleLogin: () => Promise<void>;
  getToken: () => string | null;
}

export const ExportPanel: React.FC<ExportPanelProps> = ({
  dataset,
  rows,
  needsAuth,
  onGoogleLogin,
  getToken,
}) => {
  const [newSheetTitle, setNewSheetTitle] = useState(
    `${dataset.source.fileName.replace(/\.[^.]+$/, '')} - Đã kiểm tra SKU`
  );
  const [modalMode, setModalMode] = useState<'none' | 'create_sheet' | 'update_source'>(
    'none'
  );
  const [isExportingSheet, setIsExportingSheet] = useState(false);
  const [exportSuccessUrl, setExportSuccessUrl] = useState<string | null>(null);
  const [exportSuccessMsg, setExportSuccessMsg] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const flaggedCount = rows.filter(
    (r) =>
      r.manualMark === 'marked_issue' ||
      (r.manualMark !== 'marked_valid' && r.issues.length > 0)
  ).length;

  const handleDownloadExcel = () => {
    exportMarkedExcel(dataset.headers, rows, dataset.source.fileName);
  };

  const handleCreateGoogleSheet = async () => {
    const token = getToken();
    if (!token) {
      setExportError('Phiên đăng nhập Google đã hết hạn. Vui lòng đăng nhập lại.');
      setModalMode('none');
      return;
    }
    setIsExportingSheet(true);
    setExportError(null);
    try {
      const fullHeaders = [...dataset.headers, ...AUDIT_EXPORT_HEADERS];
      const fullRows = rows.map((r) => [
        ...dataset.headers.map((h) => r.rawRow[h] ?? ''),
        ...buildAuditExportValues(r),
      ]);
      const result = await createAuditedSpreadsheet(
        newSheetTitle.trim() || 'Ket_qua_kiem_tra_SKU',
        fullHeaders,
        fullRows,
        token
      );
      setExportSuccessUrl(result.spreadsheetUrl);
      setExportSuccessMsg(
        `Đã tạo Google Sheet mới với ${rows.length} dòng và ${flaggedCount} dòng được đánh dấu.`
      );
      setModalMode('none');
    } catch (err: any) {
      setExportError(err?.message || 'Không thể tạo Google Sheet mới.');
    } finally {
      setIsExportingSheet(false);
    }
  };

  const handleWriteBackToSourceSheet = async () => {
    const token = getToken();
    if (!token || !dataset.source.spreadsheetId || !dataset.source.sheetName) {
      setExportError('Thiếu thông tin Google Sheet nguồn hoặc token đăng nhập.');
      setModalMode('none');
      return;
    }
    setIsExportingSheet(true);
    setExportError(null);
    try {
      const auditRows = rows.map((r) => buildAuditExportValues(r));
      await writeAuditColumnsToSheet(
        dataset.source.spreadsheetId,
        dataset.source.sheetName,
        1,
        dataset.headers.length,
        AUDIT_EXPORT_HEADERS,
        auditRows,
        token
      );
      setExportSuccessUrl(dataset.source.spreadsheetUrl || null);
      setExportSuccessMsg(
        `Đã ghi ${AUDIT_EXPORT_HEADERS.length} cột đánh dấu kiểm tra vào tab "${dataset.source.sheetName}" của Google Sheet gốc.`
      );
      setModalMode('none');
    } catch (err: any) {
      setExportError(err?.message || 'Không thể ghi cột đánh dấu vào Google Sheet gốc.');
    } finally {
      setIsExportingSheet(false);
    }
  };

  const isGoogleSource =
    dataset.source.type === 'google_sheets' && Boolean(dataset.source.spreadsheetId);

  return (
    <div className="space-y-6">
      <div className="max-w-2xl">
        <h2 className="text-xl font-bold text-slate-900">
          Xuất dữ liệu đã đánh dấu kiểm tra
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Tất cả {rows.length} dòng dữ liệu gốc được giữ nguyên, bổ sung thêm {AUDIT_EXPORT_HEADERS.length} cột đánh dấu trùng lặp, đối chiếu Brand/Manufacturer và đề xuất chuẩn hóa. Hiện có{' '}
          <span className="font-semibold text-slate-900 tabular-nums">
            {flaggedCount} dòng
          </span>{' '}
          được đánh dấu cần kiểm tra.
        </p>
      </div>

      {exportSuccessMsg && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{exportSuccessMsg}</span>
          </div>
          {exportSuccessUrl && (
            <a
              href={exportSuccessUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-semibold text-emerald-800 hover:underline"
            >
              <span>Mở Google Sheet</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      )}

      {exportError && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2 text-xs text-red-800">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{exportError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Option 1: Download Excel */}
        <section className="bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <Download className="w-5 h-5 text-blue-700" aria-hidden="true" />
              <h3 className="text-base font-semibold text-slate-900">
                Tải về file Excel (.xlsx) đã đánh dấu
              </h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Xuất workbook gồm 2 sheet: <span className="font-mono text-slate-800">Du_lieu_da_danh_dau</span> (toàn bộ bảng gốc + cột đánh dấu) và <span className="font-mono text-slate-800">Tong_hop_loi_trung</span> (chỉ liệt kê các SKU bị trùng hoặc sai Brand/Manufacturer).
            </p>
          </div>
          <div>
            <button
              type="button"
              onClick={handleDownloadExcel}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Tải xuống Excel (.xlsx)</span>
            </button>
          </div>
        </section>

        {/* Option 2: Export to Google Sheets */}
        <section className="bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <Table2 className="w-5 h-5 text-emerald-700" aria-hidden="true" />
              <h3 className="text-base font-semibold text-slate-900">
                Lưu kết quả đánh dấu lên Google Sheets
              </h3>
            </div>

            {needsAuth ? (
              <div className="space-y-3 pt-1">
                <p className="text-xs text-slate-600">
                  Vui lòng đăng nhập Google để tạo bảng tính mới hoặc ghi cột đánh dấu lên Google Sheet của bạn.
                </p>
                <button
                  type="button"
                  onClick={onGoogleLogin}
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
                      Sign in with Google
                    </span>
                  </div>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="new-gsheet-title"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Tên Google Sheet mới
                  </label>
                  <input
                    id="new-gsheet-title"
                    type="text"
                    value={newSheetTitle}
                    onChange={(e) => setNewSheetTitle(e.target.value)}
                    className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-700"
                  />
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setModalMode('create_sheet')}
                    className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 transition-colors cursor-pointer"
                  >
                    Tạo Google Sheet mới đã đánh dấu
                  </button>

                  {isGoogleSource && (
                    <button
                      type="button"
                      onClick={() => setModalMode('update_source')}
                      className="px-4 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      Ghi cột đánh dấu vào Google Sheet gốc
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 text-xs text-slate-500">
            Mọi thao tác tạo hoặc cập nhật Google Sheet đều yêu cầu hộp thoại xác nhận trước khi ghi dữ liệu.
          </div>
        </section>
      </div>

      {/* Explicit Confirmation Modals */}
      <ConfirmModal
        open={modalMode === 'create_sheet'}
        title="Xác nhận tạo Google Sheet mới?"
        description="Ứng dụng sẽ tạo một bảng tính Google Sheet mới trong tài khoản của bạn và ghi toàn bộ dữ liệu kèm các cột đánh dấu kiểm tra SKU."
        details={[
          `Tên file mới: ${newSheetTitle}`,
          `Số dòng dữ liệu: ${rows.length} dòng (${flaggedCount} dòng được đánh dấu)`,
          `Số cột xuất: ${dataset.headers.length + AUDIT_EXPORT_HEADERS.length} cột`,
        ]}
        confirmLabel="Xác nhận tạo Sheet mới"
        isBusy={isExportingSheet}
        onConfirm={handleCreateGoogleSheet}
        onCancel={() => setModalMode('none')}
      />

      <ConfirmModal
        open={modalMode === 'update_source'}
        title="Xác nhận ghi đè cột đánh dấu vào Google Sheet gốc?"
        description={`Thao tác này sẽ ghi trực tiếp ${AUDIT_EXPORT_HEADERS.length} cột kết quả kiểm tra SKU vào bên phải các cột hiện có trên trang tính gốc của bạn.`}
        details={[
          `Bảng tính đích: ${dataset.source.fileName}`,
          `Tab cập nhật: ${dataset.source.sheetName || 'Sheet1'}`,
          `Phạm vi: ${rows.length + 1} dòng × ${AUDIT_EXPORT_HEADERS.length} cột mới`,
        ]}
        confirmLabel="Xác nhận ghi vào Sheet gốc"
        isBusy={isExportingSheet}
        onConfirm={handleWriteBackToSourceSheet}
        onCancel={() => setModalMode('none')}
      />
    </div>
  );
};

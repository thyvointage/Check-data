import React, { useState, useEffect } from 'react';
import {
  X,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Globe,
  Loader2,
  Copy,
  Flag,
  Package,
  Info,
} from 'lucide-react';
import type { AuditedRow, ManualMarkStatus } from '../types/sku';

interface SkuDetailDrawerProps {
  row: AuditedRow | null;
  allRows: AuditedRow[];
  isAuditingSingle: boolean;
  onClose: () => void;
  onSelectRow: (rowIndex: number) => void;
  onVerifySingleRow: (row: AuditedRow) => void;
  onUpdateManualOverride: (
    rowIndex: number,
    mark: ManualMarkStatus,
    note: string,
    normalizedSku?: string
  ) => void;
}

export const SkuDetailDrawer: React.FC<SkuDetailDrawerProps> = ({
  row,
  allRows,
  isAuditingSingle,
  onClose,
  onSelectRow,
  onVerifySingleRow,
  onUpdateManualOverride,
}) => {
  const [noteDraft, setNoteDraft] = useState('');
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setNoteDraft(row?.manualNote || '');
    setImgFailed(false);
  }, [row?.rowIndex, row?.manualNote]);

  if (!row) return null;

  const statusBadge = (status?: string) => {
    if (status === 'correct') {
      return (
        <span className="text-xs font-semibold text-emerald-700">Đúng</span>
      );
    }
    if (status === 'incorrect') {
      return <span className="text-xs font-semibold text-red-700">Sai lệch</span>;
    }
    if (status === 'missing') {
      return <span className="text-xs font-semibold text-amber-700">Thiếu</span>;
    }
    return <span className="text-xs text-slate-500">Chưa rõ</span>;
  };

  const relatedRows = Array.from(
    new Set([
      ...row.exactDuplicateRows,
      ...row.duplicateBarcodeRows,
      ...row.nearDuplicateRows,
    ])
  )
    .filter((idx) => idx !== row.rowIndex)
    .map((idx) => allRows.find((r) => r.rowIndex === idx))
    .filter((r): r is AuditedRow => Boolean(r));

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-slate-900/35"
      onClick={onClose}
    >
      <aside
        className="w-full max-w-xl bg-white h-full border-l border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        aria-label={`Chi tiết kiểm tra dòng ${row.rowIndex}`}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-mono text-slate-500 tabular-nums">
              Dòng #{row.rowIndex}
            </div>
            <h2 className="text-base font-semibold text-slate-900 leading-snug">
              {row.sku}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng chi tiết"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* 1. Structured SKU Breakdown + Product Image */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold text-slate-500">
              Thông tin sản phẩm & Cấu trúc SKU
            </h3>
            <div className="flex gap-3 items-start">
              <div className="w-16 h-16 rounded-md border border-slate-200 bg-slate-50 flex items-center justify-center shrink-0 overflow-hidden">
                {row.imageUrl && !imgFailed ? (
                  <img
                    src={row.imageUrl}
                    alt={row.sku}
                    referrerPolicy="no-referrer"
                    onError={() => setImgFailed(true)}
                    className="w-full h-full object-contain bg-white"
                  />
                ) : (
                  <Package className="w-6 h-6 text-slate-400" aria-hidden="true" />
                )}
              </div>
              <div className="flex-1 grid grid-cols-2 gap-2.5 bg-slate-50 border border-slate-200 rounded-md p-3 text-xs">
                <div>
                  <span className="text-slate-500 block">Mã Barcode</span>
                  <span className="font-mono font-medium text-slate-900">
                    {row.barcode || 'Không có (--)'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Ngành hàng / Quy cách</span>
                  <span className="font-medium text-slate-900">
                    {row.parsed.category} · {row.parsed.packaging}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Brand (Trong file)</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {row.parsed.brand}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Manufacturer (Trong file)</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {row.parsed.manufacturer}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Format (Tên format)</span>
                  <span
                    className={`font-medium ${
                      row.formatValue ? 'text-slate-900' : 'text-amber-700 font-semibold'
                    }`}
                  >
                    {row.formatValue || 'Trống (--)'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Benefit (Tên benefit)</span>
                  <span
                    className={`font-medium ${
                      row.benefitValue ? 'text-slate-900' : 'text-amber-700 font-semibold'
                    }`}
                  >
                    {row.benefitValue || 'Trống (--)'}
                  </span>
                </div>
              </div>
            </div>
            {row.issues.includes('missing_info') && (
              <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-900">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
                <span>
                  SKU trạng thái <strong>Chuẩn hóa</strong> nhưng bị phát hiện <strong>thiếu thông tin (N/A)</strong>.
                </span>
              </div>
            )}
            {!row.issues.includes('missing_info') && row.infoStatus === 'missing_info' && (
              <div className="flex items-start gap-2 p-3 bg-slate-100 border border-slate-200 rounded-md text-xs text-slate-700">
                <Info className="w-4 h-4 shrink-0 mt-0.5 text-slate-500" />
                <span>
                  Thuộc trạng thái <strong>Thiếu thông tin</strong> (không tính là lỗi, bỏ qua lỗi thiếu thông tin / quy cách / Format-Benefit).
                </span>
              </div>
            )}
            {row.infoStatus === 'unstandardized' && (
              <div className="flex items-start gap-2 p-3 bg-slate-100 border border-slate-200 rounded-md text-xs text-slate-700">
                <Info className="w-4 h-4 shrink-0 mt-0.5 text-slate-500" />
                <span>
                  Thuộc trạng thái <strong>Chưa chuẩn hóa</strong> (bỏ qua lỗi thiếu thông tin / quy cách / Format-Benefit).
                </span>
              </div>
            )}
            {row.missingFormatBenefitReason && (
              <div className="flex items-start gap-2 p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                <span>{row.missingFormatBenefitReason}</span>
              </div>
            )}
            {row.internalBrandConflictReason && (
              <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{row.internalBrandConflictReason}</span>
              </div>
            )}
            {row.parsed.specConflictReason && row.issues.includes('spec_conflict') && (
              <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{row.parsed.specConflictReason}</span>
              </div>
            )}
          </section>

          {/* 2. Internet Verification Result */}
          <section className="space-y-3 pt-4 border-t border-slate-200">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-blue-700" aria-hidden="true" />
                <h3 className="text-xs font-semibold text-slate-900">
                  Kết quả đối chiếu Internet (Google Search)
                </h3>
              </div>
              <button
                type="button"
                disabled={isAuditingSingle}
                onClick={() => onVerifySingleRow(row)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100 cursor-pointer disabled:opacity-50"
              >
                {isAuditingSingle ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Globe className="w-3.5 h-3.5" />
                )}
                <span>{row.internetResult ? 'Kiểm tra lại' : 'Đối chiếu ngay'}</span>
              </button>
            </div>

            {row.internetResult ? (
              <div className="border border-slate-200 rounded-md p-4 space-y-3.5 bg-white">
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Brand thực tế</span>
                      {statusBadge(row.internetResult.brandStatus)}
                    </div>
                    <div className="mt-1 font-mono font-semibold text-slate-900">
                      {row.internetResult.verifiedBrand}
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Manufacturer thực tế</span>
                      {statusBadge(row.internetResult.manufacturerStatus)}
                    </div>
                    <div className="mt-1 font-mono font-semibold text-slate-900">
                      {row.internetResult.verifiedManufacturer}
                    </div>
                  </div>
                </div>

                {row.barcode && (
                  <div className="pt-2.5 border-t border-slate-100 text-xs flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-slate-500">Tra cứu Barcode ({row.barcode}): </span>
                      <span className="font-medium text-slate-900">
                        {row.internetResult.barcodeProductInfo || 'Chưa có thông tin tên SP'}
                      </span>
                    </div>
                    {row.internetResult.barcodeMatchStatus === 'matched' ? (
                      <span className="font-semibold text-emerald-700">Khớp Barcode</span>
                    ) : row.internetResult.barcodeMatchStatus === 'mismatch' ? (
                      <span className="font-semibold text-red-700">Lệch Barcode</span>
                    ) : (
                      <span className="text-slate-500">Chưa tìm thấy trên web</span>
                    )}
                  </div>
                )}

                <div className="pt-2.5 border-t border-slate-100 text-xs text-slate-700 leading-relaxed">
                  {row.internetResult.explanationVi}
                </div>

                {row.internetResult.verifiedProductName && (
                  <div className="pt-2.5 border-t border-slate-100 space-y-2">
                    <div className="text-xs font-medium text-slate-600">
                      Tên SKU chuẩn hóa đề xuất:
                    </div>
                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded text-xs font-medium text-slate-900">
                      {row.internetResult.verifiedProductName}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateManualOverride(
                          row.rowIndex,
                          row.manualMark,
                          noteDraft,
                          row.internetResult?.verifiedProductName
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>
                        {row.appliedNormalizedSku === row.internetResult.verifiedProductName
                          ? 'Đã áp dụng tên chuẩn hóa này'
                          : 'Áp dụng tên SKU chuẩn hóa'}
                      </span>
                    </button>
                  </div>
                )}

                {row.internetResult.sources.length > 0 && (
                  <div className="pt-2.5 border-t border-slate-100 space-y-1.5">
                    <div className="text-xs font-medium text-slate-500">
                      Nguồn tham chiếu trên Internet:
                    </div>
                    <ul className="space-y-1">
                      {row.internetResult.sources.map((src, idx) => (
                        <li key={idx}>
                          <a
                            href={src.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs text-blue-700 hover:underline break-all"
                          >
                            <ExternalLink className="w-3 h-3 shrink-0" />
                            <span>{src.title}</span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-600">
                SKU này chưa được đối chiếu trên Internet. Bấm "Đối chiếu ngay" để xác minh Brand và Nhà sản xuất qua Google Search.
              </div>
            )}
          </section>

          {/* 3. Duplicate & Near-Duplicate Links */}
          <section className="space-y-2.5 pt-4 border-t border-slate-200">
            <div className="flex items-center gap-2">
              <Copy className="w-4 h-4 text-amber-700" aria-hidden="true" />
              <h3 className="text-xs font-semibold text-slate-900">
                Các dòng trùng lặp & gần giống ({relatedRows.length})
              </h3>
            </div>
            {row.nearDuplicateReason && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded p-2.5">
                {row.nearDuplicateReason}
              </p>
            )}
            {relatedRows.length === 0 ? (
              <p className="text-xs text-slate-500">
                Không có dòng nào khác trong file trùng hoặc gần giống SKU này.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md overflow-hidden">
                {relatedRows.map((rel) => (
                  <li key={rel.rowIndex}>
                    <button
                      type="button"
                      onClick={() => onSelectRow(rel.rowIndex)}
                      className="w-full text-left px-3 py-2.5 hover:bg-slate-50 transition-colors cursor-pointer flex items-start justify-between gap-2"
                    >
                      <div className="space-y-0.5">
                        <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                          Dòng #{rel.rowIndex}{' '}
                          {row.exactDuplicateRows.includes(rel.rowIndex)
                            ? '· Trùng chính xác'
                            : '· Biến thể gần giống'}
                        </div>
                        <div className="text-xs font-medium text-slate-900">
                          {rel.sku}
                        </div>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* 4. Manual Marking & Auditor Note */}
          <section className="space-y-3 pt-4 border-t border-slate-200">
            <div className="flex items-center gap-2">
              <Flag className="w-4 h-4 text-slate-700" aria-hidden="true" />
              <h3 className="text-xs font-semibold text-slate-900">
                Đánh dấu thủ công & Ghi chú kiểm tra
              </h3>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  onUpdateManualOverride(
                    row.rowIndex,
                    'auto',
                    noteDraft,
                    row.appliedNormalizedSku
                  )
                }
                className={`px-3 py-1.5 text-xs font-medium rounded border cursor-pointer ${
                  row.manualMark === 'auto'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                Tự động theo hệ thống
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateManualOverride(
                    row.rowIndex,
                    'marked_issue',
                    noteDraft,
                    row.appliedNormalizedSku
                  )
                }
                className={`px-3 py-1.5 text-xs font-medium rounded border cursor-pointer ${
                  row.manualMark === 'marked_issue'
                    ? 'bg-red-700 text-white border-red-700'
                    : 'bg-white text-red-700 border-red-200 hover:bg-red-50'
                }`}
              >
                Đánh dấu lỗi / Cần sửa
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateManualOverride(
                    row.rowIndex,
                    'marked_valid',
                    noteDraft,
                    row.appliedNormalizedSku
                  )
                }
                className={`px-3 py-1.5 text-xs font-medium rounded border cursor-pointer ${
                  row.manualMark === 'marked_valid'
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50'
                }`}
              >
                Duyệt hợp lệ
              </button>
            </div>

            <div className="space-y-2">
              <textarea
                rows={2}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder="Nhập ghi chú kiểm tra riêng cho dòng này..."
                className="w-full p-2.5 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-700"
              />
              <button
                type="button"
                onClick={() =>
                  onUpdateManualOverride(
                    row.rowIndex,
                    row.manualMark,
                    noteDraft,
                    row.appliedNormalizedSku
                  )
                }
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded hover:bg-blue-800 cursor-pointer"
              >
                Lưu ghi chú
              </button>
            </div>
          </section>

          {/* 5. Original Row Metadata */}
          <section className="space-y-2 pt-4 border-t border-slate-200">
            <h3 className="text-xs font-semibold text-slate-500">
              Toàn bộ cột gốc tại dòng #{row.rowIndex}
            </h3>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs bg-slate-50 border border-slate-200 rounded-md p-3.5">
              {Object.entries(row.rawRow).map(([k, v]) => (
                <div key={k} className="col-span-1">
                  <dt className="text-slate-500 truncate">{k}</dt>
                  <dd className="font-mono text-slate-800 break-words">
                    {v || '-'}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </aside>
    </div>
  );
};

import React from 'react';
import type { AuditedRow, DatasetSourceInfo } from '../types/sku';

interface AuditSummaryBarProps {
  rows: AuditedRow[];
  uniqueSkuCount: number;
  internetCheckedUniqueCount: number;
  isAuditingOnline: boolean;
  auditProgress: { done: number; total: number };
  source: DatasetSourceInfo;
}

export const AuditSummaryBar: React.FC<AuditSummaryBarProps> = ({
  rows,
  uniqueSkuCount,
  internetCheckedUniqueCount,
  isAuditingOnline,
  auditProgress,
  source,
}) => {
  const duplicateRowsCount = rows.filter(
    (r) =>
      r.issues.includes('exact_duplicate') ||
      r.issues.includes('barcode_duplicate') ||
      r.issues.includes('near_duplicate')
  ).length;

  const brandMfgIssueCount = rows.filter(
    (r) =>
      r.issues.includes('brand_mismatch') ||
      r.issues.includes('manufacturer_mismatch') ||
      r.issues.includes('spec_conflict') ||
      r.issues.includes('missing_info') ||
      r.issues.includes('missing_format_benefit')
  ).length;

  const missingFormatBenefitCount = rows.filter((r) =>
    r.issues.includes('missing_format_benefit')
  ).length;

  const totalFlaggedRows = rows.filter(
    (r) =>
      r.manualMark === 'marked_issue' ||
      (r.manualMark !== 'marked_valid' && r.issues.length > 0)
  ).length;

  return (
    <section aria-label="Tổng quan kiểm tra dữ liệu" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-slate-700">{source.fileName}</span>
          {source.sheetName && (
            <>
              <span aria-hidden="true">·</span>
              <span>Tab: {source.sheetName}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{rows.length} dòng dữ liệu</span>
        </div>
        <div className="tabular-nums">
          Cần đánh dấu: <span className="font-semibold text-slate-900">{totalFlaggedRows}</span> / {rows.length} dòng
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Tổng dòng / SKU duy nhất</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {rows.length}
            </span>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              / {uniqueSkuCount} SKU duy nhất
            </span>
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Trùng lặp & Biến thể gần giống</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className={`text-2xl font-bold font-mono tabular-nums ${
                duplicateRowsCount > 0 ? 'text-amber-700' : 'text-slate-900'
              }`}
            >
              {duplicateRowsCount}
            </span>
            <span className="text-xs text-slate-500">dòng liên quan</span>
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">
            Trùng/Sai Brand, NSX & Format-Benefit
          </div>
          <div className="mt-1.5 flex items-baseline gap-2 flex-wrap">
            <span
              className={`text-2xl font-bold font-mono tabular-nums ${
                brandMfgIssueCount > 0 ? 'text-red-700' : 'text-slate-900'
              }`}
            >
              {brandMfgIssueCount}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              cảnh báo ({missingFormatBenefitCount} trống Format/Benefit)
            </span>
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Đối chiếu Internet (Google Search)</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-blue-700 font-mono tabular-nums">
              {internetCheckedUniqueCount}
            </span>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              / {uniqueSkuCount} SKU
            </span>
          </div>
          {isAuditingOnline && auditProgress.total > 0 && (
            <div className="mt-2 w-full bg-slate-100 h-1.5 rounded overflow-hidden">
              <div
                className="bg-blue-700 h-full transition-all duration-200"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round((auditProgress.done / auditProgress.total) * 100)
                  )}%`,
                }}
              />
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

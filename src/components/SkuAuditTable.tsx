import React, { useMemo, useState } from 'react';
import {
  Search,
  Globe,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Flag,
  Loader2,
  ChevronRight,
  HelpCircle,
  Info,
} from 'lucide-react';
import type { AuditedRow, ManualMarkStatus } from '../types/sku';

export type TableFilterMode =
  | 'all'
  | 'flagged'
  | 'duplicates'
  | 'brand_mfg'
  | 'missing_format_benefit'
  | 'missing'
  | 'valid';

interface SkuAuditTableProps {
  rows: AuditedRow[];
  isAuditingOnline: boolean;
  auditError: string | null;
  onRunInternetAuditAll: (onlyUnchecked: boolean) => void;
  onVerifySelectedRows: (rowIndices: number[]) => void;
  onSelectRow: (rowIndex: number) => void;
  selectedRowIndex: number | null;
  onBulkManualMark: (rowIndices: number[], mark: ManualMarkStatus) => void;
}

export const SkuAuditTable: React.FC<SkuAuditTableProps> = ({
  rows,
  isAuditingOnline,
  auditError,
  onRunInternetAuditAll,
  onVerifySelectedRows,
  onSelectRow,
  selectedRowIndex,
  onBulkManualMark,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<TableFilterMode>('all');
  const [checkedRows, setCheckedRows] = useState<Set<number>>(new Set());

  const counts = useMemo(() => {
    const flagged = rows.filter(
      (r) =>
        r.manualMark === 'marked_issue' ||
        (r.manualMark !== 'marked_valid' && r.issues.length > 0)
    ).length;
    const duplicates = rows.filter(
      (r) =>
        r.issues.includes('exact_duplicate') ||
        r.issues.includes('barcode_duplicate') ||
        r.issues.includes('near_duplicate')
    ).length;
    const brandMfg = rows.filter(
      (r) =>
        r.issues.includes('brand_mismatch') ||
        r.issues.includes('manufacturer_mismatch') ||
        r.issues.includes('spec_conflict')
    ).length;
    const missingFormatBenefit = rows.filter((r) =>
      r.issues.includes('missing_format_benefit')
    ).length;
    const missing = rows.filter(
      (r) => r.issues.includes('missing_info') || r.infoStatus === 'missing_info'
    ).length;
    const valid = rows.filter(
      (r) =>
        r.manualMark === 'marked_valid' ||
        (r.manualMark === 'auto' && r.issues.length === 0 && r.infoStatus === 'normal')
    ).length;
    return {
      all: rows.length,
      flagged,
      duplicates,
      brandMfg,
      missingFormatBenefit,
      missing,
      valid,
    };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((r) => {
      if (filterMode === 'flagged') {
        const isFlagged =
          r.manualMark === 'marked_issue' ||
          (r.manualMark !== 'marked_valid' && r.issues.length > 0);
        if (!isFlagged) return false;
      } else if (filterMode === 'duplicates') {
        if (
          !r.issues.includes('exact_duplicate') &&
          !r.issues.includes('barcode_duplicate') &&
          !r.issues.includes('near_duplicate')
        ) {
          return false;
        }
      } else if (filterMode === 'brand_mfg') {
        if (
          !r.issues.includes('brand_mismatch') &&
          !r.issues.includes('manufacturer_mismatch') &&
          !r.issues.includes('spec_conflict')
        ) {
          return false;
        }
      } else if (filterMode === 'missing_format_benefit') {
        if (!r.issues.includes('missing_format_benefit')) return false;
      } else if (filterMode === 'missing') {
        if (!r.issues.includes('missing_info') && r.infoStatus !== 'missing_info') {
          return false;
        }
      } else if (filterMode === 'valid') {
        const isValid =
          r.manualMark === 'marked_valid' ||
          (r.manualMark === 'auto' && r.issues.length === 0 && r.infoStatus === 'normal');
        if (!isValid) return false;
      }

      if (!q) return true;
      const haystack = [
        r.sku,
        r.barcode,
        r.parsed.brand,
        r.parsed.manufacturer,
        r.brandDuplicateClusterId || '',
        r.mfgDuplicateClusterId || '',
        r.internalBrandConflictReason || '',
        r.internetResult?.verifiedBrand || '',
        r.internetResult?.verifiedManufacturer || '',
        ...Object.values(r.rawRow),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [rows, filterMode, searchQuery]);

  const uncheckedCount = useMemo(
    () => rows.filter((r) => !r.internetResult).length,
    [rows]
  );

  const toggleAllFiltered = () => {
    if (
      filteredRows.length > 0 &&
      filteredRows.every((r) => checkedRows.has(r.rowIndex))
    ) {
      setCheckedRows(new Set());
    } else {
      setCheckedRows(new Set(filteredRows.map((r) => r.rowIndex)));
    }
  };

  const toggleRowCheck = (rowIndex: number, e: React.MouseEvent) => {
    e.stopPropagation();
    const next = new Set(checkedRows);
    if (next.has(rowIndex)) next.delete(rowIndex);
    else next.add(rowIndex);
    setCheckedRows(next);
  };

  const renderIssueCell = (row: AuditedRow) => {
    if (row.manualMark === 'marked_valid') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Đã duyệt hợp lệ</span>
        </span>
      );
    }

    if (row.manualMark === 'marked_issue') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 px-2 py-0.5 rounded">
          <Flag className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Đánh dấu lỗi</span>
        </span>
      );
    }

    if (row.issues.length === 0) {
      if (row.infoStatus === 'missing_info') {
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded">
            <Info className="w-3.5 h-3.5 shrink-0 text-slate-500" aria-hidden="true" />
            <span>Thiếu thông tin</span>
          </span>
        );
      }
      if (row.infoStatus === 'unstandardized') {
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded">
            <Info className="w-3.5 h-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            <span>Chưa chuẩn hóa</span>
          </span>
        );
      }
      if (row.internetResult) {
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Hợp lệ</span>
          </span>
        );
      }
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
          <HelpCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Chờ đối chiếu web</span>
        </span>
      );
    }

    const hasSevere =
      row.issues.includes('brand_mismatch') ||
      row.issues.includes('manufacturer_mismatch') ||
      row.issues.includes('spec_conflict');

    const labels: string[] = [];
    if (row.issues.includes('brand_mismatch')) labels.push('Trùng/Sai Brand');
    if (row.issues.includes('manufacturer_mismatch')) labels.push('Trùng/Sai NSX');
    if (row.issues.includes('spec_conflict')) labels.push('Lỗi quy cách');
    if (row.issues.includes('exact_duplicate')) labels.push('Trùng SKU');
    if (row.issues.includes('barcode_duplicate')) labels.push('Trùng Barcode');
    if (row.issues.includes('near_duplicate')) labels.push('Trùng biến thể');
    if (row.issues.includes('missing_format_benefit')) {
      if (row.missingFormatBenefitReason?.includes('cả cột Format và Benefit')) {
        labels.push('Thiếu Format & Benefit');
      } else if (row.missingFormatBenefitReason?.includes('Format')) {
        labels.push('Thiếu Format');
      } else {
        labels.push('Thiếu Benefit');
      }
    }
    if (row.issues.includes('missing_info')) labels.push('Lỗi thiếu thông tin');

    return (
      <span
        className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2 py-0.5 rounded border ${
          hasSevere
            ? 'text-red-800 bg-red-50 border-red-200'
            : 'text-amber-800 bg-amber-50 border-amber-200'
        }`}
      >
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate max-w-[220px]">{labels.join(' · ')}</span>
      </span>
    );
  };

  const filterTabs: Array<{ id: TableFilterMode; label: string; count: number }> = [
    { id: 'all', label: 'Tất cả', count: counts.all },
    { id: 'flagged', label: 'Cần đánh dấu', count: counts.flagged },
    { id: 'duplicates', label: 'Trùng lặp', count: counts.duplicates },
    { id: 'brand_mfg', label: 'Trùng / Sai Brand & NSX', count: counts.brandMfg },
    {
      id: 'missing_format_benefit',
      label: 'Thiếu Format / Benefit',
      count: counts.missingFormatBenefit,
    },
    { id: 'missing', label: 'Thiếu thông tin', count: counts.missing },
    { id: 'valid', label: 'Hợp lệ', count: counts.valid },
  ];

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Search Input */}
          <div className="relative flex-1 max-w-md">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm tên SKU, Brand, Manufacturer, mã receipt..."
              className="w-full h-10 pl-9 pr-3 text-xs bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-700"
            />
          </div>

          {/* Primary Internet Verification Action */}
          <div className="flex flex-wrap items-center gap-2">
            {checkedRows.size > 0 && (
              <div className="flex items-center gap-1.5 mr-2 pr-3 border-r border-slate-200">
                <span className="text-xs text-slate-600 tabular-nums">
                  Đã chọn {checkedRows.size}:
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onBulkManualMark(Array.from(checkedRows), 'marked_issue');
                    setCheckedRows(new Set());
                  }}
                  className="px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded hover:bg-red-100 cursor-pointer whitespace-nowrap"
                >
                  Đánh dấu lỗi
                </button>
                <button
                  type="button"
                  disabled={isAuditingOnline}
                  onClick={() => {
                    onVerifySelectedRows(Array.from(checkedRows));
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100 cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  <Globe className="w-3 h-3" aria-hidden="true" />
                  <span>Đối chiếu dòng chọn</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onBulkManualMark(Array.from(checkedRows), 'marked_valid');
                    setCheckedRows(new Set());
                  }}
                  className="px-2.5 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100 cursor-pointer whitespace-nowrap"
                >
                  Duyệt hợp lệ
                </button>
              </div>
            )}

            {uncheckedCount > 0 && uncheckedCount < rows.length && (
              <button
                type="button"
                disabled={isAuditingOnline}
                onClick={() => onRunInternetAuditAll(true)}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Kiểm tra phần chưa đối chiếu</span>
              </button>
            )}

            <button
              type="button"
              disabled={isAuditingOnline}
              onClick={() => onRunInternetAuditAll(false)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              {isAuditingOnline ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span>Đang đối chiếu Internet...</span>
                </>
              ) : (
                <>
                  <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Đối chiếu Brand/NSX trên Internet</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Segmented Filter Controls */}
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {filterTabs.map((tab) => {
            const active = filterMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}{' '}
                <span className="font-mono tabular-nums text-slate-400 ml-1">
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {auditError && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
            {auditError}
          </div>
        )}
      </div>

      {/* High-Density Audit Data Grid */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-2.5 pl-4 pr-2 w-9">
                  <input
                    type="checkbox"
                    aria-label="Chọn tất cả các dòng đang lọc"
                    checked={
                      filteredRows.length > 0 &&
                      filteredRows.every((r) => checkedRows.has(r.rowIndex))
                    }
                    onChange={toggleAllFiltered}
                    className="rounded border-slate-300 text-blue-700 cursor-pointer"
                  />
                </th>
                <th className="py-2.5 px-2 w-12 font-mono">Dòng</th>
                <th className="py-2.5 px-3 min-w-[280px]">Tên SKU sản phẩm</th>
                <th className="py-2.5 px-3 min-w-[190px]">Brand / Manufacturer</th>
                <th className="py-2.5 px-3 min-w-[160px]">Trùng lặp</th>
                <th className="py-2.5 px-3 min-w-[190px]">Đánh dấu kiểm tra</th>
                <th className="py-2.5 pl-2 pr-4 w-10 text-right" aria-label="Chi tiết" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500">
                    Không có dòng SKU nào khớp với bộ lọc hiện tại.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const isSelected = selectedRowIndex === row.rowIndex;
                  const isFlagged =
                    row.manualMark === 'marked_issue' ||
                    (row.manualMark !== 'marked_valid' && row.issues.length > 0);
                  const brandMismatch = row.internetResult?.brandStatus === 'incorrect';
                  const mfgMismatch =
                    row.internetResult?.manufacturerStatus === 'incorrect';

                  return (
                    <tr
                      key={row.rowIndex}
                      onClick={() => onSelectRow(row.rowIndex)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-blue-50/70'
                          : isFlagged
                            ? 'bg-amber-50/25 hover:bg-slate-50'
                            : 'hover:bg-slate-50'
                      }`}
                    >
                      <td
                        className="py-2.5 pl-4 pr-2 align-top"
                        onClick={(e) => toggleRowCheck(row.rowIndex, e)}
                      >
                        <input
                          type="checkbox"
                          aria-label={`Chọn dòng ${row.rowIndex}`}
                          checked={checkedRows.has(row.rowIndex)}
                          onChange={() => {}}
                          className="mt-0.5 rounded border-slate-300 text-blue-700 cursor-pointer"
                        />
                      </td>
                      <td className="py-2.5 px-2 font-mono tabular-nums text-slate-500 align-top">
                        #{row.rowIndex}
                      </td>
                      <td className="py-2.5 px-3 align-top">
                        <div className="font-medium text-slate-900 leading-snug">
                          {row.appliedNormalizedSku || row.sku || '(Trống)'}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          {row.barcode && (
                            <>
                              <span className="font-mono text-slate-700">
                                {row.barcode}
                              </span>
                              {row.internetResult?.barcodeMatchStatus === 'matched' && (
                                <span className="text-emerald-700 font-medium">
                                  (Khớp BC)
                                </span>
                              )}
                              {row.internetResult?.barcodeMatchStatus === 'mismatch' && (
                                <span className="text-red-700 font-semibold">
                                  (Lệch BC)
                                </span>
                              )}
                              <span aria-hidden="true">·</span>
                            </>
                          )}
                          <span>{row.parsed.category}</span>
                          <span aria-hidden="true">·</span>
                          <span>{row.parsed.packaging}</span>
                          {row.missingFormatBenefitReason && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-amber-700 font-medium">
                                {row.missingFormatBenefitReason.includes(
                                  'cả cột Format và Benefit'
                                )
                                  ? 'Trống Format & Benefit'
                                  : row.missingFormatBenefitReason.includes('Format')
                                    ? 'Trống cột Format'
                                    : 'Trống cột Benefit'}
                              </span>
                            </>
                          )}
                          {row.appliedNormalizedSku && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-blue-700 font-medium">
                                Đã chuẩn hóa
                              </span>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 align-top">
                        <div className="space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-slate-500">Brand:</span>
                            <span
                              className={`font-mono font-semibold ${
                                brandMismatch
                                  ? 'text-red-700 line-through'
                                  : 'text-slate-900'
                              }`}
                            >
                              {row.parsed.brand}
                            </span>
                            {row.internetResult &&
                              brandMismatch &&
                              row.internetResult.verifiedBrand && (
                                <span className="font-mono font-semibold text-emerald-700">
                                  → {row.internetResult.verifiedBrand}
                                </span>
                              )}
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-slate-500">NSX:</span>
                            <span
                              className={`font-mono font-medium ${
                                mfgMismatch
                                  ? 'text-red-700 line-through'
                                  : 'text-slate-700'
                              }`}
                            >
                              {row.parsed.manufacturer}
                            </span>
                            {row.internetResult &&
                              mfgMismatch &&
                              row.internetResult.verifiedManufacturer && (
                                <span className="font-mono font-semibold text-emerald-700">
                                  → {row.internetResult.verifiedManufacturer}
                                </span>
                              )}
                          </div>
                          {(row.brandDuplicateClusterId ||
                            row.mfgDuplicateClusterId ||
                            row.internalBrandConflictReason) && (
                            <div className="text-[11px] text-red-700 font-medium leading-tight">
                              {[
                                row.brandDuplicateClusterId
                                  ? `Trùng Brand (${row.brandDuplicateClusterId})`
                                  : '',
                                row.mfgDuplicateClusterId
                                  ? `Trùng NSX (${row.mfgDuplicateClusterId})`
                                  : '',
                                row.internalBrandConflictReason?.includes(
                                  'Manufacturer khác nhau'
                                )
                                  ? 'Brand gán nhiều NSX'
                                  : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 align-top">
                        {row.exactDuplicateCount > 1 ? (
                          <div className="space-y-0.5">
                            <div className="inline-flex items-center gap-1 font-mono font-semibold text-amber-800">
                              <Copy className="w-3 h-3" aria-hidden="true" />
                              <span>×{row.exactDuplicateCount} dòng</span>
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                              Dòng{' '}
                              {row.exactDuplicateRows
                                .filter((d) => d !== row.rowIndex)
                                .slice(0, 4)
                                .join(', ')}
                              {row.exactDuplicateRows.length > 5 ? '...' : ''}
                            </div>
                          </div>
                        ) : row.duplicateBarcodeRows.length > 1 ? (
                          <div className="space-y-0.5">
                            <div className="font-mono font-semibold text-red-700">
                              Trùng Barcode
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                              Dòng{' '}
                              {row.duplicateBarcodeRows
                                .filter((d) => d !== row.rowIndex)
                                .slice(0, 4)
                                .join(', ')}
                            </div>
                          </div>
                        ) : row.nearDuplicateClusterId || row.nearDuplicateRows.length > 0 ? (
                          <div className="space-y-0.5">
                            <div className="font-mono font-medium text-amber-700">
                              {row.nearDuplicateClusterId
                                ? `Nhóm ${row.nearDuplicateClusterId}`
                                : 'Trùng (Internet)'}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                              Gần giống dòng {row.nearDuplicateRows.slice(0, 3).join(', ')}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">Duy nhất</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 align-top">
                        {renderIssueCell(row)}
                      </td>
                      <td className="py-2.5 pl-2 pr-4 align-top text-right">
                        <ChevronRight
                          className="w-4 h-4 text-slate-400 inline-block"
                          aria-hidden="true"
                        />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

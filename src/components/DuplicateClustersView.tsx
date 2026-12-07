import React, { useMemo } from 'react';
import { Copy, GitCompare, Flag, CheckCircle2, Building2 } from 'lucide-react';
import type { AuditedRow, ManualMarkStatus } from '../types/sku';
import { extractBrandMfgDuplicateClusters } from '../utils/skuAnalyzer';

interface DuplicateClustersViewProps {
  rows: AuditedRow[];
  onSelectRow: (rowIndex: number) => void;
  onBulkManualMark: (rowIndices: number[], mark: ManualMarkStatus) => void;
}

export const DuplicateClustersView: React.FC<DuplicateClustersViewProps> = ({
  rows,
  onSelectRow,
  onBulkManualMark,
}) => {
  const exactGroups = useMemo(() => {
    const map = new Map<string, AuditedRow[]>();
    for (const r of rows) {
      if (r.exactDuplicateCount > 1) {
        const key = r.sku.toLowerCase().replace(/\s+/g, ' ').trim();
        const arr = map.get(key) || [];
        arr.push(r);
        map.set(key, arr);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.length - a.length);
  }, [rows]);

  const nearClusters = useMemo(() => {
    const map = new Map<string, AuditedRow[]>();
    for (const r of rows) {
      if (r.nearDuplicateClusterId) {
        const arr = map.get(r.nearDuplicateClusterId) || [];
        arr.push(r);
        map.set(r.nearDuplicateClusterId, arr);
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [rows]);

  const barcodeGroups = useMemo(() => {
    const map = new Map<string, AuditedRow[]>();
    for (const r of rows) {
      if (r.duplicateBarcodeRows.length > 1 && r.barcode) {
        const arr = map.get(r.barcode) || [];
        arr.push(r);
        map.set(r.barcode, arr);
      }
    }
    return Array.from(map.entries()).sort((a, b) => b[1].length - a[1].length);
  }, [rows]);

  const brandMfgClusters = useMemo(
    () => extractBrandMfgDuplicateClusters(rows),
    [rows]
  );

  return (
    <div className="space-y-8">
      {/* Section 0: Brand & Manufacturer Duplicates / Naming Conflicts */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Building2 className="w-5 h-5 text-red-700" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Brand / Manufacturer bị trùng lặp hoặc xung đột tên ({brandMfgClusters.length} nhóm)
            </h2>
            <p className="text-xs text-slate-500">
              Phát hiện Brand/Manufacturer trùng do lỗi chính tả, thiếu dấu, thừa hậu tố (Food/Foods), viết tắt (NUTI vs NUTIFOOD) hoặc một Brand gán nhiều NSX
            </p>
          </div>
        </div>

        {brandMfgClusters.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-6 text-center text-xs text-slate-500">
            Không phát hiện Brand hoặc Manufacturer nào bị trùng biến thể hay xung đột trong file.
          </div>
        ) : (
          <div className="space-y-3">
            {brandMfgClusters.map((cluster) => {
              const kindBadge =
                cluster.kind === 'duplicate_brand'
                  ? {
                      text: 'Trùng Brand',
                      cls: 'bg-red-50 text-red-800 border-red-200',
                    }
                  : cluster.kind === 'duplicate_manufacturer'
                    ? {
                        text: 'Trùng Manufacturer',
                        cls: 'bg-red-50 text-red-800 border-red-200',
                      }
                    : {
                        text: 'Brand gán nhiều NSX',
                        cls: 'bg-amber-50 text-amber-800 border-amber-200',
                      };

              return (
                <div
                  key={cluster.id}
                  className="bg-white border border-slate-200 rounded-lg overflow-hidden"
                >
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-slate-700">
                          {cluster.id}
                        </span>
                        <span
                          className={`px-2 py-0.5 text-[11px] font-semibold rounded border ${kindBadge.cls}`}
                        >
                          {kindBadge.text}
                        </span>
                        <span className="font-semibold text-slate-900">
                          {cluster.title}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600">
                        {cluster.reason} ·{' '}
                        <span className="font-mono tabular-nums text-slate-500">
                          {cluster.variants.length} biến thể trên {cluster.allRowIndices.length} dòng
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onSelectRow(cluster.allRowIndices[0])}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                      >
                        Mở dòng #{cluster.allRowIndices[0]}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onBulkManualMark(cluster.allRowIndices, 'marked_issue')
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded hover:bg-red-50 cursor-pointer"
                      >
                        <Flag className="w-3.5 h-3.5" />
                        <span>Đánh dấu lỗi cả nhóm</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onBulkManualMark(cluster.allRowIndices, 'marked_valid')
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-700 bg-white border border-emerald-200 rounded hover:bg-emerald-50 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Duyệt khác biệt hợp lệ</span>
                      </button>
                    </div>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {cluster.variants.map((v) => (
                      <div
                        key={v.name}
                        className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div className="space-y-0.5">
                          <div className="font-mono font-semibold text-slate-900">
                            {v.name}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {v.secondaryInfo}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {v.rowIndices.slice(0, 8).map((rowIdx) => (
                            <button
                              key={rowIdx}
                              type="button"
                              onClick={() => onSelectRow(rowIdx)}
                              className="px-2 py-0.5 font-mono text-[11px] text-blue-700 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100 cursor-pointer tabular-nums"
                            >
                              #{rowIdx}
                            </button>
                          ))}
                          {v.rowIndices.length > 8 && (
                            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                              +{v.rowIndices.length - 8} dòng
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 1: Duplicate Barcodes */}
      {barcodeGroups.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Copy className="w-5 h-5 text-red-700" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Mã Barcode bị trùng lặp ({barcodeGroups.length} mã)
              </h2>
              <p className="text-xs text-slate-500">
                Các dòng dùng chung một mã vạch (Barcode) — dấu hiệu rõ ràng nhất của SKU bị nhập trùng
              </p>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
            {barcodeGroups.map(([barcode, group]) => (
              <div
                key={barcode}
                className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="text-xs font-mono font-bold text-red-700">
                    Barcode: {barcode} · Trùng {group.length} dòng
                  </div>
                  <ul className="space-y-0.5 text-xs text-slate-700">
                    {group.map((g) => (
                      <li key={g.rowIndex}>
                        <span className="font-mono text-slate-500">#{g.rowIndex}:</span>{' '}
                        {g.sku}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSelectRow(group[0].rowIndex)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                  >
                    Mở dòng #{group[0].rowIndex}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onBulkManualMark(
                        group.slice(1).map((g) => g.rowIndex),
                        'marked_issue'
                      )
                    }
                    className="px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded hover:bg-red-100 cursor-pointer"
                  >
                    Đánh dấu {group.length - 1} dòng trùng
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Section 1: Near-Duplicate & Brand/Packaging Variant Clusters */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <GitCompare className="w-5 h-5 text-amber-700" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Nhóm SKU gần giống / Nghi ngờ trùng biến thể ({nearClusters.length} nhóm)
              </h2>
              <p className="text-xs text-slate-500">
                Các SKU khác nhau về cách viết Brand (NUTI vs NUTIFOOD), đóng gói, bản mới/cũ hoặc thiếu dung tích (N/A)
              </p>
            </div>
          </div>
        </div>

        {nearClusters.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
            Không phát hiện nhóm biến thể gần giống nào trong danh sách hiện tại.
          </div>
        ) : (
          <div className="space-y-4">
            {nearClusters.map(([clusterId, groupRows]) => {
              const uniqueSkusInCluster = Array.from(
                new Set(groupRows.map((r) => r.sku))
              );
              const reason =
                groupRows[0]?.nearDuplicateReason || 'Cần rà soát gộp SKU';
              const rowIds = groupRows.map((r) => r.rowIndex);

              return (
                <div
                  key={clusterId}
                  className="bg-white border border-slate-200 rounded-lg overflow-hidden"
                >
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-amber-800">
                          {clusterId}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-slate-800">{reason}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        {uniqueSkusInCluster.length} biến thể tên · Xuất hiện trên {groupRows.length} dòng
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onBulkManualMark(rowIds, 'marked_issue')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded hover:bg-red-50 cursor-pointer"
                      >
                        <Flag className="w-3.5 h-3.5" />
                        <span>Đánh dấu lỗi cả nhóm</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onBulkManualMark(rowIds, 'marked_valid')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-700 bg-white border border-emerald-200 rounded hover:bg-emerald-50 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Duyệt khác biệt hợp lệ</span>
                      </button>
                    </div>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {groupRows.map((r) => (
                      <div
                        key={r.rowIndex}
                        onClick={() => onSelectRow(r.rowIndex)}
                        className="px-4 py-2.5 hover:bg-slate-50 cursor-pointer flex items-center justify-between gap-4 text-xs"
                      >
                        <div className="flex items-start gap-3">
                          <span className="font-mono tabular-nums text-slate-500 w-10 shrink-0">
                            #{r.rowIndex}
                          </span>
                          <div>
                            <div className="font-medium text-slate-900">{r.sku}</div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              Brand: <span className="font-mono">{r.parsed.brand}</span> · NSX:{' '}
                              <span className="font-mono">{r.parsed.manufacturer}</span> · Quy cách:{' '}
                              {r.parsed.packaging}
                            </div>
                          </div>
                        </div>
                        <span className="text-[11px] text-blue-700 font-medium shrink-0">
                          Xem chi tiết
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 2: Exact Duplicate SKUs */}
      <section className="space-y-3 pt-4 border-t border-slate-200">
        <div className="flex items-center gap-2">
          <Copy className="w-5 h-5 text-blue-700" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              SKU lặp lại giống hệt nhau ({exactGroups.length} nhóm SKU)
            </h2>
            <p className="text-xs text-slate-500">
              Các dòng có chuỗi SKU giống nhau 100% — hữu ích để lọc danh sách SKU duy nhất hoặc phát hiện nhập trùng
            </p>
          </div>
        </div>

        {exactGroups.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
            Không có SKU nào lặp lại y hệt giữa các dòng.
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
            {exactGroups.map((group, idx) => (
              <div key={idx} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-slate-900">
                    {group[0].sku}
                  </div>
                  <div className="text-xs text-slate-500 font-mono tabular-nums">
                    Xuất hiện <span className="font-semibold text-amber-700">{group.length} lần</span> tại các dòng:{' '}
                    {group.map((g) => `#${g.rowIndex}`).join(', ')}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSelectRow(group[0].rowIndex)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                  >
                    Mở dòng #{group[0].rowIndex}
                  </button>
                  {group.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        onBulkManualMark(
                          group.slice(1).map((g) => g.rowIndex),
                          'marked_issue'
                        )
                      }
                      className="px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded hover:bg-red-100 cursor-pointer"
                    >
                      Đánh dấu {group.length - 1} dòng lặp lại
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

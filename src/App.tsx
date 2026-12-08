import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { TopBar, type WorkspaceTab } from './components/TopBar';
import { DataSourcePanel } from './components/DataSourcePanel';
import { AuditSummaryBar } from './components/AuditSummaryBar';
import { SkuAuditTable } from './components/SkuAuditTable';
import { SkuDetailDrawer } from './components/SkuDetailDrawer';
import { DuplicateClustersView } from './components/DuplicateClustersView';
import { ExportPanel } from './components/ExportPanel';
import {
  getAccessToken,
  googleSignIn,
  initAuth,
  logout,
} from './services/googleAuth';
import type {
  AuditedRow,
  ColumnMapping,
  InternetVerificationResult,
  LoadedDataset,
  ManualMarkStatus,
} from './types/sku';
import {
  buildAuditedRows,
  buildSkuAuditKey,
  parseExcelOrCsvFile,
} from './utils/skuAnalyzer';

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('source');

  // Google Workspace OAuth state
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Dataset & audit state
  const [dataset, setDataset] = useState<LoadedDataset | null>(null);
  const [internetCache, setInternetCache] = useState<
    Record<string, InternetVerificationResult>
  >({});
  const [manualOverrides, setManualOverrides] = useState<
    Record<number, { mark: ManualMarkStatus; note: string; normalizedSku?: string }>
  >({});

  // Online audit execution state
  const [isAuditingOnline, setIsAuditingOnline] = useState(false);
  const [isAuditingSingle, setIsAuditingSingle] = useState(false);
  const [auditProgress, setAuditProgress] = useState({ done: 0, total: 0 });
  const [auditError, setAuditError] = useState<string | null>(null);
  const modelCooldownRef = useRef<Map<string, number>>(new Map());
  const lastUsedModelRef = useRef<string | undefined>(undefined);
  const [selectedRowIndex, setSelectedRowIndex] = useState<number | null>(null);

  const globalFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const unsubscribe = initAuth(
      (user) => {
        setGoogleUser(user);
        setNeedsAuth(false);
      },
      (user) => {
        setGoogleUser(user);
        setNeedsAuth(true);
      }
    );
    return () => unsubscribe();
  }, []);

  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    try {
      const result = await googleSignIn();
      setGoogleUser(result.user);
      setNeedsAuth(false);
    } catch (err) {
      console.error('Google Sign-In error:', err);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleLogout = async () => {
    await logout();
    setGoogleUser(null);
    setNeedsAuth(true);
  };

  const handleDatasetLoaded = (loaded: LoadedDataset) => {
    setDataset(loaded);
    setInternetCache({});
    setManualOverrides({});
    setAuditError(null);
    setSelectedRowIndex(null);
    setActiveTab('table');
  };

  const handleGlobalFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const { parsed } = await parseExcelOrCsvFile(file);
      if (parsed.rawRows.length === 0) return;
      const isCsv = file.name.toLowerCase().endsWith('.csv');
      handleDatasetLoaded({
        source: {
          type: isCsv ? 'csv' : 'excel',
          fileName: file.name,
          sheetName: parsed.activeSheet,
          totalRawRows: parsed.rawRows.length,
          importedAt: new Date().toISOString(),
        },
        headers: parsed.headers,
        rawRows: parsed.rawRows,
        mapping: parsed.suggestedMapping,
      });
    } catch (err) {
      console.error(err);
      setActiveTab('source');
    }
  };

  const handleUpdateMapping = (mapping: ColumnMapping) => {
    if (!dataset) return;
    setDataset({ ...dataset, mapping });
  };

  const auditedRows = useMemo<AuditedRow[]>(() => {
    if (!dataset) return [];
    return buildAuditedRows(
      dataset.rawRows,
      dataset.mapping,
      internetCache,
      manualOverrides
    );
  }, [dataset, internetCache, manualOverrides]);

  const uniqueSkuEntries = useMemo(() => {
    const map = new Map<string, AuditedRow>();
    for (const r of auditedRows) {
      const key = buildSkuAuditKey(r.sku, r.barcode);
      if (!key || map.has(key)) continue;
      map.set(key, r);
    }
    return Array.from(map.entries()).map(([skuKey, row]) => ({
      skuKey,
      row,
    }));
  }, [auditedRows]);

  const internetCheckedUniqueCount = useMemo(
    () => uniqueSkuEntries.filter((e) => Boolean(internetCache[e.skuKey])).length,
    [uniqueSkuEntries, internetCache]
  );

  const flaggedCount = useMemo(
    () =>
      auditedRows.filter(
        (r) =>
          r.manualMark === 'marked_issue' ||
          (r.manualMark !== 'marked_valid' && r.issues.length > 0)
      ).length,
    [auditedRows]
  );

  const runBatchVerification = async (
    targets: Array<{ skuKey: string; row: AuditedRow }>
  ) => {
    if (targets.length === 0) return;
    const allSkusContext = uniqueSkuEntries.map((u) => u.row.sku);
    const allBrandMfgContext = Array.from(
      new Set(
        auditedRows
          .map((r) => {
            const b = r.parsed.brand.trim();
            const m = r.parsed.manufacturer.trim();
            if (!b || /^n\/a$/i.test(b) || b === '--') return '';
            return m && !/^n\/a$/i.test(m) && m !== '--' ? `${b} (${m})` : b;
          })
          .filter(Boolean)
      )
    );
    const BATCH_SIZE = 8;

    setAuditProgress({ done: 0, total: targets.length });
    setAuditError(null);

    for (let i = 0; i < targets.length; i += BATCH_SIZE) {
      if (i > 0) {
        await new Promise((resolve) => setTimeout(resolve, 700));
      }
      const now = Date.now();
      const avoidModels: string[] = [];
      for (const [m, until] of modelCooldownRef.current.entries()) {
        if (until > now) {
          avoidModels.push(m);
        } else {
          modelCooldownRef.current.delete(m);
        }
      }

      const chunk = targets.slice(i, i + BATCH_SIZE);
      const payload = {
        items: chunk.map(({ skuKey, row }) => ({
          skuKey,
          sku: row.sku,
          barcode: row.barcode || undefined,
          parsedBrand: row.parsed.brand,
          parsedManufacturer: row.parsed.manufacturer,
          categoryHint: row.parsed.category,
          sourceStatus: row.sourceStatusLabel,
          internalConflict: row.internalBrandConflictReason,
        })),
        allSkusContext,
        allBrandMfgContext,
        avoidModels,
        lastUsedModel: lastUsedModelRef.current,
      };

      const res = await fetch('/api/audit-skus', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const rawBody = await res.text();
      let data: any = null;
      try {
        data = JSON.parse(rawBody);
      } catch {
        data = null;
      }

      if (!res.ok) {
        const rawSnippet = rawBody
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 180);
        const structuredError =
          typeof data?.error === 'string' && !data.error.trim().startsWith('{')
            ? data.error
            : typeof data?.error?.message === 'string'
              ? data.error.message
              : typeof data?.message === 'string'
                ? data.message
                : '';
        const msg =
          structuredError ||
          (res.status === 404 || res.status === 405
            ? `Không tìm thấy API /api/audit-skus (${res.status}). Hãy đảm bảo thư mục /api đã được deploy lên Vercel.`
            : res.status === 504 || res.status === 502
              ? `Máy chủ phản hồi quá thời gian (${res.status} Timeout). Vui lòng thử chọn từng nhóm nhỏ bằng nút "Đối chiếu dòng chọn".`
              : res.status === 429
                ? 'Tất cả model dự phòng đều tạm hết hạn mức (429 RESOURCE_EXHAUSTED). Vui lòng đợi 1 phút rồi bấm "Kiểm tra phần chưa đối chiếu".'
                : rawSnippet
                  ? `Lỗi khi đối chiếu SKU trên Internet (HTTP ${res.status}): ${rawSnippet}`
                  : `Lỗi khi đối chiếu SKU trên Internet (HTTP ${res.status}). Vui lòng kiểm tra GEMINI_API_KEY và thử lại.`);
        throw new Error(msg);
      }

      if (typeof data?.modelUsed === 'string' && data.modelUsed) {
        lastUsedModelRef.current = data.modelUsed;
      }
      if (Array.isArray(data?.rateLimitedModels)) {
        for (const m of data.rateLimitedModels) {
          if (typeof m === 'string' && m) {
            modelCooldownRef.current.set(m, Date.now() + 65_000);
          }
        }
      }
      if (Array.isArray(data?.unavailableModels)) {
        for (const m of data.unavailableModels) {
          if (typeof m === 'string' && m) {
            modelCooldownRef.current.set(m, Date.now() + 1_800_000);
          }
        }
      }

      const results = (data?.results || []) as InternetVerificationResult[];
      setInternetCache((prev) => {
        const next = { ...prev };
        for (const r of results) {
          next[r.skuKey] = r;
        }
        return next;
      });
      setAuditProgress((prev) => ({
        ...prev,
        done: Math.min(prev.total, i + chunk.length),
      }));
    }
  };

  const handleRunInternetAuditAll = async (onlyUnchecked: boolean) => {
    const targets = onlyUnchecked
      ? uniqueSkuEntries.filter((u) => !internetCache[u.skuKey])
      : uniqueSkuEntries;

    if (targets.length === 0) return;

    setIsAuditingOnline(true);
    try {
      await runBatchVerification(targets);
    } catch (err: any) {
      setAuditError(
        err?.message || 'Không thể hoàn tất đối chiếu Internet. Vui lòng thử lại.'
      );
    } finally {
      setIsAuditingOnline(false);
    }
  };

  const handleVerifySelectedRows = async (rowIndices: number[]) => {
    const selectedSet = new Set(rowIndices);
    const map = new Map<string, AuditedRow>();
    for (const r of auditedRows) {
      if (!selectedSet.has(r.rowIndex)) continue;
      const skuKey = buildSkuAuditKey(r.sku, r.barcode);
      if (skuKey && !map.has(skuKey)) {
        map.set(skuKey, r);
      }
    }
    const targets = Array.from(map.entries()).map(([skuKey, row]) => ({
      skuKey,
      row,
    }));
    if (targets.length === 0) return;

    setIsAuditingOnline(true);
    try {
      await runBatchVerification(targets);
    } catch (err: any) {
      setAuditError(
        err?.message || 'Không thể hoàn tất đối chiếu các dòng đã chọn.'
      );
    } finally {
      setIsAuditingOnline(false);
    }
  };

  const handleVerifySingleRow = async (row: AuditedRow) => {
    const skuKey = buildSkuAuditKey(row.sku, row.barcode);
    if (!skuKey) return;
    setIsAuditingSingle(true);
    setAuditError(null);
    try {
      await runBatchVerification([{ skuKey, row }]);
    } catch (err: any) {
      setAuditError(err?.message || 'Không thể đối chiếu SKU này.');
    } finally {
      setIsAuditingSingle(false);
    }
  };

  const handleUpdateManualOverride = (
    rowIndex: number,
    mark: ManualMarkStatus,
    note: string,
    normalizedSku?: string
  ) => {
    setManualOverrides((prev) => ({
      ...prev,
      [rowIndex]: { mark, note, normalizedSku },
    }));
  };

  const handleBulkManualMark = (rowIndices: number[], mark: ManualMarkStatus) => {
    setManualOverrides((prev) => {
      const next = { ...prev };
      for (const idx of rowIndices) {
        next[idx] = {
          mark,
          note: next[idx]?.note || '',
          normalizedSku: next[idx]?.normalizedSku,
        };
      }
      return next;
    });
  };

  const selectedRow = useMemo(
    () =>
      selectedRowIndex !== null
        ? auditedRows.find((r) => r.rowIndex === selectedRowIndex) || null
        : null,
    [auditedRows, selectedRowIndex]
  );

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        hasDataset={Boolean(dataset)}
        flaggedCount={flaggedCount}
        onTriggerUpload={() => globalFileInputRef.current?.click()}
      />

      <input
        ref={globalFileInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="hidden"
        onChange={handleGlobalFileChange}
      />

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-8 space-y-6">
        {dataset && activeTab !== 'source' && (
          <AuditSummaryBar
            rows={auditedRows}
            uniqueSkuCount={uniqueSkuEntries.length}
            internetCheckedUniqueCount={internetCheckedUniqueCount}
            isAuditingOnline={isAuditingOnline}
            auditProgress={auditProgress}
            source={dataset.source}
          />
        )}

        {activeTab === 'source' && (
          <DataSourcePanel
            googleUser={googleUser}
            needsAuth={needsAuth}
            isLoggingIn={isLoggingIn}
            onGoogleLogin={handleGoogleLogin}
            onGoogleLogout={handleGoogleLogout}
            getToken={getAccessToken}
            onDatasetLoaded={handleDatasetLoaded}
            currentDataset={dataset}
            onUpdateMapping={handleUpdateMapping}
            onProceedToTable={() => setActiveTab('table')}
          />
        )}

        {activeTab === 'table' && dataset && (
          <SkuAuditTable
            rows={auditedRows}
            isAuditingOnline={isAuditingOnline}
            auditError={auditError}
            onRunInternetAuditAll={handleRunInternetAuditAll}
            onVerifySelectedRows={handleVerifySelectedRows}
            onSelectRow={(idx) => setSelectedRowIndex(idx)}
            selectedRowIndex={selectedRowIndex}
            onBulkManualMark={handleBulkManualMark}
          />
        )}

        {activeTab === 'duplicates' && dataset && (
          <DuplicateClustersView
            rows={auditedRows}
            onSelectRow={(idx) => setSelectedRowIndex(idx)}
            onBulkManualMark={handleBulkManualMark}
          />
        )}

        {activeTab === 'export' && dataset && (
          <ExportPanel
            dataset={dataset}
            rows={auditedRows}
            needsAuth={needsAuth}
            onGoogleLogin={handleGoogleLogin}
            getToken={getAccessToken}
          />
        )}
      </main>

      <SkuDetailDrawer
        row={selectedRow}
        allRows={auditedRows}
        isAuditingSingle={isAuditingSingle}
        onClose={() => setSelectedRowIndex(null)}
        onSelectRow={(idx) => setSelectedRowIndex(idx)}
        onVerifySingleRow={handleVerifySingleRow}
        onUpdateManualOverride={handleUpdateManualOverride}
      />
    </div>
  );
}

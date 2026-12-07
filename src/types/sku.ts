export type AuditIssueType =
  | 'exact_duplicate'
  | 'barcode_duplicate'
  | 'near_duplicate'
  | 'brand_mismatch'
  | 'manufacturer_mismatch'
  | 'spec_conflict'
  | 'missing_info'
  | 'missing_format_benefit';

export type ManualMarkStatus = 'auto' | 'marked_issue' | 'marked_valid';

export type RowInfoStatus = 'normal' | 'missing_info' | 'unstandardized';

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface ParsedSkuInfo {
  rawSku: string;
  category: string;
  brand: string;
  manufacturer: string;
  variant: string;
  packaging: string;
  volumes: string[];
  hasNaPlaceholder: boolean;
  hasSpecConflict: boolean;
  specConflictReason?: string;
}

export interface InternetVerificationResult {
  skuKey: string;
  brandStatus: 'correct' | 'incorrect' | 'uncertain' | 'missing';
  manufacturerStatus: 'correct' | 'incorrect' | 'uncertain' | 'missing';
  barcodeMatchStatus?: 'matched' | 'mismatch' | 'not_found' | 'no_barcode';
  barcodeProductInfo?: string;
  verifiedBrand: string;
  verifiedManufacturer: string;
  verifiedProductName: string;
  isDuplicateOnlineWith: string[];
  hasSpecIssue: boolean;
  explanationVi: string;
  confidence: 'high' | 'medium' | 'low';
  sources: GroundingSource[];
  checkedAt: string;
}

export interface BrandMfgDuplicateCluster {
  id: string;
  kind: 'duplicate_brand' | 'duplicate_manufacturer' | 'brand_multi_manufacturer';
  title: string;
  reason: string;
  variants: Array<{
    name: string;
    secondaryInfo: string;
    rowIndices: number[];
  }>;
  allRowIndices: number[];
}

export interface AuditedRow {
  rowIndex: number; // 1-based original data row index
  rawRow: Record<string, string>;
  sku: string;
  barcode: string;
  imageUrl: string;
  formatValue: string;
  benefitValue: string;
  sourceStatusLabel?: string;
  infoStatus: RowInfoStatus;
  parsed: ParsedSkuInfo;
  // Local duplicate analysis
  exactDuplicateCount: number;
  exactDuplicateRows: number[];
  duplicateBarcodeRows: number[];
  nearDuplicateClusterId: string | null;
  nearDuplicateRows: number[];
  nearDuplicateReason?: string;
  internalBrandConflictReason?: string;
  brandDuplicateClusterId?: string | null;
  mfgDuplicateClusterId?: string | null;
  missingFormatBenefitReason?: string;
  // Internet audit result (matched by normalized SKU key)
  internetResult?: InternetVerificationResult;
  // Manual override & note
  manualMark: ManualMarkStatus;
  manualNote: string;
  appliedNormalizedSku?: string;
  // Computed issues
  issues: AuditIssueType[];
}

export interface DatasetSourceInfo {
  type: 'excel' | 'csv' | 'google_sheets' | 'sample';
  fileName: string;
  sheetName?: string;
  spreadsheetId?: string;
  spreadsheetUrl?: string;
  totalRawRows: number;
  importedAt: string;
}

export interface ColumnMapping {
  skuColumn: string;
  brandColumn: string;
  manufacturerColumn: string;
  categoryColumn: string;
  barcodeColumn: string;
  imageColumn: string;
  formatColumn: string;
  benefitColumn: string;
  statusColumn?: string;
}

export interface LoadedDataset {
  source: DatasetSourceInfo;
  headers: string[];
  rawRows: Record<string, string>[];
  mapping: ColumnMapping;
}

import * as XLSX from 'xlsx';
import type {
  AuditedRow,
  AuditIssueType,
  BrandMfgDuplicateCluster,
  ColumnMapping,
  InternetVerificationResult,
  ManualMarkStatus,
  ParsedSkuInfo,
} from '../types/sku';

export interface ParsedSheetTable {
  sheetNames: string[];
  activeSheet: string;
  headers: string[];
  rawRows: Record<string, string>[];
  headerRowNumber1Based: number;
  suggestedMapping: ColumnMapping;
}

const KNOWN_MANUFACTURER_ALIASES: Record<string, string> = {
  NUTI: 'NUTIFOOD',
  NUTIFOOD: 'NUTIFOOD',
  FAMI: 'VINASOY',
  VEYO: 'VINASOY',
  VINASOY: 'VINASOY',
  VINAMILK: 'VINAMILK',
  GOLDSOY: 'VINAMILK',
  'SUPER SOY': 'VINAMILK',
  VEGEMIL: "DR.CHUNG'S FOOD",
  VEGIMIL: "DR.CHUNG'S FOOD",
  OATSIDE: 'OATSIDE',
  BORING: 'BORING',
  'TH TRUE OAT': 'TH GROUP',
  'TH GROUP': 'TH GROUP',
  LOF: 'LOF (IDP)',
  LIF: 'LOF (IDP)',
  IDP: 'LOF (IDP)',
};

const BRAND_TYPO_CANONICAL: Record<string, string> = {
  vegimil: 'vegemil',
};

const BRAND_ALIAS_CANONICAL: Record<string, string> = {
  nutifood: 'nuti',
};

function stripDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

function normalizeEntityCompact(input: string): string {
  return stripDiacritics(input)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function normalizeEntityPrimaryCompact(input: string): string {
  const withoutParens = input.replace(/\([^)]*\)/g, ' ');
  return normalizeEntityCompact(withoutParens);
}

function normalizeEntityRoot(input: string): string {
  const cleaned = stripDiacritics(input)
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(
      /\b(import\s*(?:&|and|va)?\s*export|xuat\s*nhap\s*khau|thuc\s*pham\s*dinh\s*duong|thuc\s*pham|pharmaceutical|viet\s*nam|vietnam|co\.?\s*ltd\.?|ltd\.?|jsc|tnhh|corp\.?|corporation|company|group|foods?)\b/gi,
      ' '
    );
  return cleaned.replace(/[^a-z0-9]/g, '');
}

function extractTypoStem(compact: string): string {
  return compact.replace(/(milk|soy|dairy|foods?|drink|juice|water|vietnam|group)$/i, '');
}

function isLikelyTypoPair(c1: string, c2: string): boolean {
  if (!c1 || !c2 || c1 === c2) return false;
  // Do not treat "Brand A" vs "Brand B" or "Brand 1" vs "Brand 2" as typos
  if (
    c1.length === c2.length &&
    c1.length >= 2 &&
    c1.slice(0, -1) === c2.slice(0, -1) &&
    (/[0-9]/.test(c1.slice(-1)) || c1.length <= 7)
  ) {
    return false;
  }
  const stem1 = extractTypoStem(c1);
  const stem2 = extractTypoStem(c2);
  if (stem1.length < 5 || stem2.length < 5) return false;
  const dist = levenshtein(c1, c2);
  if (c1.length >= 5 && c2.length >= 5 && dist === 1) return true;
  if (c1.length >= 10 && c2.length >= 10 && dist <= 2) return true;
  return false;
}

function areBrandNamesDuplicate(b1: string, b2: string): { match: boolean; reason: string } {
  if (b1.toUpperCase().trim() === b2.toUpperCase().trim()) {
    return { match: false, reason: '' };
  }
  const c1 = normalizeEntityCompact(b1);
  const c2 = normalizeEntityCompact(b2);
  if (!c1 || !c2) return { match: false, reason: '' };

  if (c1 === c2) {
    return { match: true, reason: 'Trùng tên Brand nhưng khác dấu/khoảng trắng/ký tự' };
  }

  const p1 = normalizeEntityPrimaryCompact(b1);
  const p2 = normalizeEntityPrimaryCompact(b2);
  if (p1.length >= 3 && p1 === p2) {
    return { match: true, reason: 'Trùng tên Brand (biến thể kèm chú thích ngoặc đơn)' };
  }

  const typo1 = BRAND_TYPO_CANONICAL[b1.toLowerCase().trim()] || b1.toLowerCase().trim();
  const typo2 = BRAND_TYPO_CANONICAL[b2.toLowerCase().trim()] || b2.toLowerCase().trim();
  if (typo1 === typo2) {
    return { match: true, reason: 'Tên Brand gần giống nhau (nghi sai chính tả)' };
  }

  const alias1 = BRAND_ALIAS_CANONICAL[b1.toLowerCase().trim()] || b1.toLowerCase().trim();
  const alias2 = BRAND_ALIAS_CANONICAL[b2.toLowerCase().trim()] || b2.toLowerCase().trim();
  if (alias1 === alias2) {
    return { match: true, reason: 'Trùng Brand dạng tên viết tắt / tên công ty mẹ' };
  }

  const r1 = normalizeEntityRoot(b1);
  const r2 = normalizeEntityRoot(b2);
  if (r1.length >= 5 && r1 === r2) {
    return { match: true, reason: 'Trùng tên Brand (khác hậu tố Food/Foods/Group/Vietnam)' };
  }

  if (isLikelyTypoPair(c1, c2)) {
    return { match: true, reason: 'Tên Brand gần giống nhau (nghi sai chính tả)' };
  }

  return { match: false, reason: '' };
}

function areManufacturerNamesDuplicate(
  m1: string,
  m2: string
): { match: boolean; reason: string } {
  if (m1.toUpperCase().trim() === m2.toUpperCase().trim()) {
    return { match: false, reason: '' };
  }
  const c1 = normalizeEntityCompact(m1);
  const c2 = normalizeEntityCompact(m2);
  if (!c1 || !c2) return { match: false, reason: '' };

  if (c1 === c2) {
    return {
      match: true,
      reason: 'Trùng tên Manufacturer nhưng khác dấu/khoảng trắng/ký tự',
    };
  }

  const p1 = normalizeEntityPrimaryCompact(m1);
  const p2 = normalizeEntityPrimaryCompact(m2);
  if (p1.length >= 3 && p1 === p2) {
    return {
      match: true,
      reason: 'Trùng tên Manufacturer (biến thể kèm chú thích ngoặc đơn)',
    };
  }

  const r1 = normalizeEntityRoot(m1);
  const r2 = normalizeEntityRoot(m2);
  if (r1.length >= 4 && r1 === r2) {
    return {
      match: true,
      reason: 'Trùng tên Manufacturer (khác hậu tố Food/Foods/Import Export/Group)',
    };
  }

  if (isLikelyTypoPair(c1, c2)) {
    return {
      match: true,
      reason: 'Tên Manufacturer gần giống nhau (nghi sai chính tả)',
    };
  }

  return { match: false, reason: '' };
}

const NON_MANUFACTURER_PARENS = new Set([
  'có đường',
  'ít đường',
  'không đường',
  'combo chung sp',
  'combo khác sp',
  'bản mới',
  'bản cũ',
  'original',
  'less sugar',
  'k2',
  '48 hộp',
  '36 hộp',
  '24 hộp',
  '24 chai',
  'mã 1',
  'mã 2',
  '200ml',
  '180ml',
  '110ml',
  '1l',
]);

export function normalizeTextForCompare(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildSkuAuditKey(sku: string, barcode?: string): string {
  const normSku = normalizeTextForCompare(sku);
  const cleanBarcode = (barcode || '').trim();
  if (cleanBarcode && !isPlaceholder(cleanBarcode)) {
    return `${normSku}::bc=${cleanBarcode}`;
  }
  return normSku;
}

type SugarProfile =
  | 'no_sugar'
  | 'no_added_sugar'
  | 'very_low_sugar'
  | 'low_sugar'
  | 'with_sugar'
  | 'unspecified';

function extractSugarProfile(
  sku: string,
  rawRow?: Record<string, string>,
  formatColName?: string
): SugarProfile {
  const formatCol = (
    (formatColName ? rawRow?.[formatColName] : undefined) ||
    rawRow?.['Tên format'] ||
    ''
  )
    .toLowerCase()
    .trim();
  const combined = `${sku} ${formatCol}`.toLowerCase().normalize('NFC');

  if (/\bkhông bổ sung đường\b/i.test(combined)) return 'no_added_sugar';
  if (/\brất ít đường\b/i.test(combined)) return 'very_low_sugar';
  if (/\b(không đường|unsweetened|no sugar|sugar free)\b/i.test(combined)) {
    return 'no_sugar';
  }
  if (/\b(ít đường|ít ngọt|less sugar|30%)\b/i.test(combined)) {
    return 'low_sugar';
  }
  if (/\b(có đường)\b/i.test(combined)) return 'with_sugar';
  return 'unspecified';
}

interface PackSignature {
  container: string; // hop | bich | chai | lon | tui | can | unspecified
  baseValueMlOrG: number | null; // numeric value converted to base (e.g. 1l -> 1000, 400g -> 400)
  unit: string; // ml | l | g | kg | missing | ''
  rawMeasure: string; // e.g. "400g", "400ml", "110"
  comboCount: number | null; // e.g. Lô/Lốc 4 -> 4
  caseCount: number | null; // e.g. Thùng 36 -> 36
}

function extractPackSignature(sku: string): PackSignature {
  const s = sku.toLowerCase().normalize('NFC');

  let container = 'unspecified';
  if (/\bhộp\s*giấy\b|\bhộp\b/i.test(s)) container = 'hop';
  else if (/\bbịch\b/i.test(s)) container = 'bich';
  else if (/\bchai\b/i.test(s)) container = 'chai';
  else if (/\blon\b/i.test(s)) container = 'lon';
  else if (/\btúi\b/i.test(s)) container = 'tui';
  else if (/\bcan\b/i.test(s)) container = 'can';

  let baseValueMlOrG: number | null = null;
  let unit = '';
  let rawMeasure = '';

  const unitMatch = s.match(
    /(?:^|[^\p{L}\p{N}])(\d+(?:[.,]\d+)?)\s*(ml|l|lít|g|gr|gam|kg)(?![\p{L}\p{N}])/iu
  );
  if (unitMatch) {
    const num = parseFloat(unitMatch[1].replace(',', '.'));
    const rawU = unitMatch[2].toLowerCase();
    rawMeasure = `${unitMatch[1]}${rawU}`;
    if (rawU === 'l' || rawU === 'lít') {
      baseValueMlOrG = Math.round(num * 1000);
      unit = 'l';
    } else if (rawU === 'kg') {
      baseValueMlOrG = Math.round(num * 1000);
      unit = 'kg';
    } else if (rawU === 'g' || rawU === 'gr' || rawU === 'gam') {
      baseValueMlOrG = Math.round(num);
      unit = 'g';
    } else {
      baseValueMlOrG = Math.round(num);
      unit = 'ml';
    }
  } else {
    // Check missing unit right after container e.g. "Hộp giấy 110 Lô/Lốc" or "Bịch 200"
    const missingUnitMatch = s.match(
      /(?:^|\s)(?:hộp\s*giấy|hộp|bịch|chai|lon|túi|can)\s+(\d{2,4})(?!\s*(?:ml|l|lít|g|gr|gam|kg)(?![\p{L}\p{N}]))(?![\p{L}\p{N}])/iu
    );
    if (missingUnitMatch) {
      baseValueMlOrG = parseInt(missingUnitMatch[1], 10);
      unit = 'missing';
      rawMeasure = missingUnitMatch[1];
    }
  }

  const comboMatch = s.match(/lô\/lốc\s*(?:\([^)]+\)\s*)?(\d+)|\blốc\s+(\d+)/i);
  const comboCount = comboMatch ? parseInt(comboMatch[1] || comboMatch[2], 10) : null;

  const caseMatch = s.match(/thùng\s+(\d+)/i);
  const caseCount = caseMatch ? parseInt(caseMatch[1], 10) : null;

  return {
    container,
    baseValueMlOrG,
    unit,
    rawMeasure,
    comboCount,
    caseCount,
  };
}

/**
 * Normalizes synonyms and wording variations ONLY for product core comparison
 * (e.g. "hương dâu" vs "vị dâu", "socola" vs "chocolate", "hộp giấy" vs "hộp",
 * while keeping sugar profile & unit numbers separate).
 */
function normalizeVariantTokens(variant: string): Set<string> {
  let s = variant
    .toLowerCase()
    .normalize('NFC')
    .replace(/\bn\/a\b/gi, ' ')
    .replace(/\((?:mã\s*\d+|\d+\s*(?:hộp|chai)|bản\s*(?:cũ|mới)|thêm\s*\d+%[^)]*)\)/gi, ' ')
    .replace(/-?\s*bản\s*(?:cũ|mới)\b/gi, ' ')
    // Remove trailing container/unit/pack noise if any remained in variant
    .replace(/\bhộp\s*giấy\b/gi, ' ')
    .replace(/\b(hộp|bịch|chai|lon|túi\s*có\s*vòi|túi|can|lô\/lốc|lốc|thùng|combo\s*chung\s*sp)\b/gi, ' ')
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:ml|l|lít|g|gr|gam|kg)?\b/gi, ' ')
    // Wording synonyms: "hương dâu" == "vị dâu", "mùi dâu" == "vị dâu"
    .replace(/\b(hương|vị|mùi)\s+/gi, ' ')
    .replace(/\bsocola\b|\bsô\s*cô\s*la\b/gi, 'chocolate')
    .replace(/\bmatcha\b/gi, 'trà xanh')
    .replace(/\bnguyên\s*bản\b|\btruyền\s*thống\b/gi, 'original');

  for (const [typo, canonical] of Object.entries(BRAND_TYPO_CANONICAL)) {
    s = s.replace(new RegExp(`\\b${typo}\\b`, 'gi'), canonical);
  }

  const tokens = s
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter((t) => t.length > 0);

  return new Set(tokens);
}

const DISTINCT_INGREDIENT_PATTERNS: Array<[string, RegExp]> = [
  ['de_cuoi', /\bdẻ\s*cười\b|\bpistachio\b/i],
  ['oc_cho', /\bóc\s*chó\b|\bwalnut\b/i],
  ['hanh_nhan', /\bhạnh\s*nhân\b|\balmond\b/i],
  ['hat_dieu', /\bhạt\s*điều\b|\bcashew\b/i],
  ['mac_ca', /\bmắc\s*ca\b|\bmacca\b|\bmacadamia\b/i],
  ['hat_phi', /\bhạt\s*phỉ\b|\bhazelnut\b/i],
  ['hat_sen', /\bhạt\s*sen\b|\blotus\b/i],
  ['hat_de', /\bhạt\s*dẻ\b(?!\s*cười)|\bchestnut\b/i],
  ['hat_chia', /\bhạt\s*chia\b|\bchia\b/i],
  ['huong_duong', /\bhướng\s*dương\b|\bsunflower\b/i],
  ['hat_bi', /\bhạt\s*bí\b|\bbí\s*xanh\b|\bpumpkin\b/i],
  ['dau_phong', /\bđậu\s*phộng\b|\blạc\b|\bpeanut\b/i],
  ['yen_mach', /\byến\s*mạch\b|\boat\b/i],
  ['me_den', /\bmè\s*đen\b|\bvừng\s*đen\b|\bblack\s*sesame\b/i],
  ['me_trang', /\bmè\s*trắng\b|\bvừng\s*trắng\b/i],
  ['dau_den', /\bđậu\s*đen\b|\bblack\s*bean\b/i],
  ['dau_xanh', /\bđậu\s*xanh\b|\bmung\s*bean\b/i],
  ['dau_do', /\bđậu\s*đỏ\b|\bred\s*bean\b/i],
  ['dau_ga', /\bđậu\s*gà\b|\bchickpea\b/i],
  ['gao_lut', /\bgạo\s*lứt\b|\bbrown\s*rice\b/i],
  ['gao_do', /\bgạo\s*đỏ\b/i],
  ['nep_cam', /\bnếp\s*cẩm\b/i],
  ['ngo', /\bbắp\b|\bngô\b|\bcorn\b/i],
  ['quinoa', /\bdiêm\s*mạch\b|\bquinoa\b/i],
  ['mach_nha', /\bmạch\s*nha\b|\bmalt\b/i],
  ['dau', /\bdâu(?:\s*tây)?\b|\bstrawberry\b/i],
  ['chuoi', /\bchuối\b|\bbanana\b/i],
  ['nho', /\bnho\b|\bgrape\b/i],
  ['xoai', /\bxoài\b|\bmango\b/i],
  ['cam', /\bcam\b|\borange\b/i],
  ['thach_dua', /\bthạch\s*dừa\b/i],
  ['dua', /\bsữa\s*dừa\b|\bdừa\b|\bcoconut\b/i],
  ['chocolate', /\bsocola\b|\bsô\s*cô\s*la\b|\bchocolate\b|\bcacao\b/i],
  ['ca_phe', /\bcà\s*phê\b|\bcoffee\b|\bmocha\b/i],
  ['tra_xanh', /\btrà\s*xanh\b|\bmatcha\b/i],
  ['tra_den', /\btrà\s*đen\b|\bblack\s*tea\b/i],
  ['la_dua', /\blá\s*dứa\b|\bpandan\b/i],
  ['pho_mai', /\bphô\s*mai\b|\bcheese\b/i],
  ['bac_ha', /\bbạc\s*hà\b|\bmint\b/i],
  ['vanilla', /\bvani\b|\bvanilla\b/i],
  ['duong_den', /\bđường\s*đen\b|\bbrown\s*sugar\b/i],
  ['to_yen', /\btổ\s*yến\b|\bbird'?s\s*nest\b/i],
  ['cookies', /\bcookies?\b/i],
  ['canxi', /\bcanxi\b|\bcalcium\b/i],
  ['collagen', /\bcollagen\b/i],
];

function extractIngredientSignature(
  sku: string,
  category?: string,
  benefit?: string
): string {
  const combined = `${sku} ${category || ''} ${benefit || ''}`
    .toLowerCase()
    .normalize('NFC');
  const found: string[] = [];
  for (const [key, pattern] of DISTINCT_INGREDIENT_PATTERNS) {
    if (pattern.test(combined)) {
      found.push(key);
    }
  }
  return Array.from(new Set(found)).sort().join('|');
}

function normalizeAttributeForCompare(val: string): string {
  if (!val || isPlaceholder(val)) return '';
  let s = val.toLowerCase().normalize('NFC');
  s = s
    .replace(/\bsocola\b|\bsô\s*cô\s*la\b/gi, 'chocolate')
    .replace(/\bmatcha\b/gi, 'trà xanh')
    .replace(/\s+/g, ' ')
    .trim();
  return s;
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  return dp[m][n];
}

function isPlaceholder(val?: string): boolean {
  const v = (val ?? '').trim();
  return !v || v === '--' || v === '-' || /^n\/a$/i.test(v);
}

export function parseSkuMetadata(
  rawSku: string,
  explicitBrand?: string,
  explicitManufacturer?: string,
  explicitCategory?: string
): ParsedSkuInfo {
  const cleaned = rawSku.replace(/\s+/g, ' ').trim();
  const hasNaInSku = /\bN\/A\b/i.test(cleaned);

  const volumeMatches =
    cleaned.match(
      /(?<!\p{L})\d+(?:[.,]\d+)?\s*(?:ml|l|lít|g|gr|gam|kg)(?![\p{L}\p{N}])/giu
    ) || [];
  const normalizedVolumes = Array.from(
    new Set(volumeMatches.map((v) => v.toLowerCase().replace(/\s+/g, '')))
  );

  let parsedBrand = '';
  let parsedMfg = '';
  let category =
    explicitCategory && !isPlaceholder(explicitCategory) ? explicitCategory.trim() : '';
  let variant = '';
  let packaging = '';

  const brandMfgRegex = /([A-ZÀ-Ỹ0-9][A-ZÀ-Ỹ0-9\s.&'-]{0,32}?)\s*\(([^()]{1,45})\)/g;
  let matchedIndex = -1;
  let matchedLength = 0;

  let m: RegExpExecArray | null;
  while ((m = brandMfgRegex.exec(cleaned)) !== null) {
    const candidateBrand = m[1].trim();
    const candidateMfg = m[2].trim();
    if (NON_MANUFACTURER_PARENS.has(candidateMfg.toLowerCase())) {
      continue;
    }
    const hasUpper =
      /[A-ZÀ-Ỹ]/.test(candidateBrand) || candidateBrand.toUpperCase() === 'N/A';
    if (!hasUpper) continue;

    parsedBrand = candidateBrand;
    parsedMfg = candidateMfg;
    matchedIndex = m.index;
    matchedLength = m[0].length;
    break;
  }

  if (matchedIndex >= 0) {
    if (!category) {
      category = cleaned.slice(0, matchedIndex).trim();
    }
    const rest = cleaned.slice(matchedIndex + matchedLength).trim();
    const packMatch = rest.match(
      /(?:^|\s)((?:Hộp giấy|Hộp|Bịch|Chai|Lon|Túi có vòi|Túi|Can|Lốc|Lô\/Lốc|Thùng|N\/A)(?=\s|$).*)$/i
    );
    if (packMatch) {
      packaging = packMatch[1].trim();
      variant = rest.slice(0, packMatch.index).trim();
    } else {
      variant = rest;
    }
  } else {
    variant = cleaned;
  }

  const brand =
    explicitBrand && !isPlaceholder(explicitBrand)
      ? explicitBrand.trim()
      : parsedBrand || 'N/A';
  const manufacturer =
    explicitManufacturer && !isPlaceholder(explicitManufacturer)
      ? explicitManufacturer.trim()
      : parsedMfg || 'N/A';

  let hasSpecConflict = false;
  let specConflictReason: string | undefined;

  if (normalizedVolumes.length > 1) {
    hasSpecConflict = true;
    specConflictReason = `Xung đột dung tích trong cùng tên SKU (${normalizedVolumes.join(' vs ')})`;
  } else if (
    /\b(?:Hộp giấy|Hộp|Bịch|Chai|Lon)\s+\d+\s+(?:Lô|Lốc|Thùng)/i.test(cleaned)
  ) {
    hasSpecConflict = true;
    specConflictReason = 'Thiếu đơn vị dung tích (ml/l/g) trong tên SKU';
  }

  const missingBrandOrMfg = isPlaceholder(brand) || isPlaceholder(manufacturer);

  return {
    rawSku: cleaned,
    category: category || 'Chưa phân loại',
    brand,
    manufacturer,
    variant: variant || cleaned,
    packaging: packaging || normalizedVolumes[0] || 'N/A',
    volumes: normalizedVolumes,
    hasNaPlaceholder: hasNaInSku || missingBrandOrMfg,
    hasSpecConflict,
    specConflictReason,
  };
}

export function detectColumnMapping(headers: string[]): ColumnMapping {
  const lower = headers.map((h) => h.toLowerCase().trim());

  const findHeader = (patterns: RegExp[]): string => {
    for (const pat of patterns) {
      const idx = lower.findIndex((h) => pat.test(h));
      if (idx >= 0) return headers[idx];
    }
    return '';
  };

  const skuColumn =
    findHeader([
      /^sku$/i,
      /^mô\s*tả$/i,
      /tên\s*sku/i,
      /mã\s*sku/i,
      /mô\s*tả/i,
      /product\s*description/i,
      /sản\s*phẩm/i,
      /sku/i,
    ]) || headers[0] || '';

  const brandColumn = findHeader([
    /^tên\s*brand$/i,
    /^brand$/i,
    /thương\s*hiệu/i,
    /nhãn\s*hàng/i,
  ]);

  const manufacturerColumn = findHeader([
    /^manufacturer$/i,
    /nhà\s*sản\s*xuất/i,
    /^nsx$/i,
    /công\s*ty/i,
  ]);

  const categoryColumn = findHeader([
    /^tên\s*sub-?class$/i,
    /^tên\s*product/i,
    /^category$/i,
    /ngành\s*hàng/i,
    /loại/i,
  ]);

  const barcodeColumn = findHeader([
    /^mã\s*barcode$/i,
    /barcode/i,
    /mã\s*vạch/i,
    /ean/i,
    /gtin/i,
  ]);

  const imageColumn = findHeader([/^hình\s*ảnh$/i, /image/i, /ảnh/i]);

  const formatColumn = findHeader([
    /^tên\s*format$/i,
    /^format$/i,
    /\bformat\b/i,
  ]);

  const benefitColumn = findHeader([
    /^tên\s*benefit$/i,
    /^benefit$/i,
    /\bbenefit\b/i,
  ]);

  const statusColumn = findHeader([
    /^chuẩn\s*hóa$/i,
    /^trạng\s*thái$/i,
    /^status$/i,
  ]);

  return {
    skuColumn,
    brandColumn,
    manufacturerColumn,
    categoryColumn,
    barcodeColumn,
    imageColumn,
    formatColumn,
    benefitColumn,
    statusColumn,
  };
}

export function matrixToParsedTable(
  matrix: unknown[][],
  sheetNames: string[],
  activeSheet: string
): ParsedSheetTable {
  let headerRowIdx = -1;
  for (let i = 0; i < Math.min(matrix.length, 25); i++) {
    const row = matrix[i] || [];
    const nonEmpty = row.map((c) => String(c ?? '').trim()).filter(Boolean);
    if (
      nonEmpty.length >= 2 &&
      !nonEmpty[0].toLowerCase().startsWith('applied filters')
    ) {
      headerRowIdx = i;
      break;
    }
  }

  if (headerRowIdx < 0) {
    headerRowIdx = 0;
  }

  const rawHeaders = (matrix[headerRowIdx] || []).map((cell, idx) => {
    const val = String(cell ?? '').trim();
    return val || `Cột_${idx + 1}`;
  });

  const headerCounts = new Map<string, number>();
  const headers = rawHeaders.map((h) => {
    const c = (headerCounts.get(h) || 0) + 1;
    headerCounts.set(h, c);
    return c > 1 ? `${h} (${c})` : h;
  });

  const rawRows: Record<string, string>[] = [];
  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const rowArr = matrix[r] || [];
    const stringCells = rowArr.map((c) => String(c ?? '').trim());
    const nonEmptyCount = stringCells.filter(Boolean).length;
    if (nonEmptyCount === 0) continue;

    const firstNonEmpty = stringCells.find(Boolean) || '';
    if (firstNonEmpty.toLowerCase().startsWith('applied filters:')) {
      break;
    }

    const rowObj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      rowObj[h] = stringCells[idx] ?? '';
    });
    rawRows.push(rowObj);
  }

  const suggestedMapping = detectColumnMapping(headers);
  return {
    sheetNames,
    activeSheet,
    headers,
    rawRows,
    headerRowNumber1Based: headerRowIdx + 1,
    suggestedMapping,
  };
}

export async function parseExcelOrCsvFile(
  file: File,
  preferredSheet?: string
): Promise<{ workbook: XLSX.WorkBook; parsed: ParsedSheetTable }> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', raw: false });
  const sheetNames = workbook.SheetNames;
  const activeSheet =
    preferredSheet && sheetNames.includes(preferredSheet)
      ? preferredSheet
      : sheetNames[0];
  const sheet = workbook.Sheets[activeSheet];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    blankrows: false,
  });
  const parsed = matrixToParsedTable(matrix, sheetNames, activeSheet);
  return { workbook, parsed };
}

export function parseCsvText(csvText: string, name = 'sample.csv'): ParsedSheetTable {
  const workbook = XLSX.read(csvText, { type: 'string', raw: false });
  const sheetNames = workbook.SheetNames;
  const activeSheet = sheetNames[0] || 'Sheet1';
  const sheet = workbook.Sheets[activeSheet];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    blankrows: false,
  });
  return matrixToParsedTable(matrix, [name], activeSheet);
}

export function buildAuditedRows(
  rawRows: Record<string, string>[],
  mapping: ColumnMapping,
  internetCache: Record<string, InternetVerificationResult>,
  manualOverrides: Record<
    number,
    { mark: ManualMarkStatus; note: string; normalizedSku?: string }
  >
): AuditedRow[] {
  const parsedList = rawRows.map((rawRow, idx) => {
    const sku = (rawRow[mapping.skuColumn] ?? '').trim();
    const explicitBrand = mapping.brandColumn ? rawRow[mapping.brandColumn] : undefined;
    const explicitMfg = mapping.manufacturerColumn
      ? rawRow[mapping.manufacturerColumn]
      : undefined;
    const explicitCat = mapping.categoryColumn ? rawRow[mapping.categoryColumn] : undefined;
    const barcodeRaw = mapping.barcodeColumn ? rawRow[mapping.barcodeColumn] : '';
    const barcode = isPlaceholder(barcodeRaw) ? '' : barcodeRaw.trim();
    const imageRaw = mapping.imageColumn ? rawRow[mapping.imageColumn] : '';
    const imageUrl =
      imageRaw && /^https?:\/\//i.test(imageRaw.trim()) ? imageRaw.trim() : '';
    const formatRaw = mapping.formatColumn ? rawRow[mapping.formatColumn] : '';
    const benefitRaw = mapping.benefitColumn ? rawRow[mapping.benefitColumn] : '';
    const formatValue = isPlaceholder(formatRaw) ? '' : formatRaw.trim();
    const benefitValue = isPlaceholder(benefitRaw) ? '' : benefitRaw.trim();
    const statusRaw = mapping.statusColumn ? (rawRow[mapping.statusColumn] ?? '').trim() : '';

    const parsed = parseSkuMetadata(sku, explicitBrand, explicitMfg, explicitCat);
    const rowHasNa =
      parsed.hasNaPlaceholder ||
      Object.values(rawRow).some((v) => /\bN\/A\b/i.test(String(v ?? '')));
    const hasStatusCol = Boolean(mapping.statusColumn);
    const isStandardizedRow = hasStatusCol ? /^chuẩn\s*hóa$/i.test(statusRaw) : true;
    const isDeclaredMissingInfo =
      /thiếu\s*thông\s*tin/i.test(statusRaw) ||
      (!hasStatusCol &&
        Object.values(rawRow).some((v) => /thiếu\s*thông\s*tin/i.test(String(v ?? ''))));
    const isDeclaredUnstandardized = /chưa\s*chuẩn\s*hóa/i.test(statusRaw);
    const isDeclaredUnknown = /không\s*xác\s*định/i.test(statusRaw);

    let infoStatus: 'normal' | 'missing_info' | 'unstandardized' = 'normal';
    if (!isStandardizedRow) {
      if (isDeclaredMissingInfo || isDeclaredUnknown || rowHasNa) {
        infoStatus = 'missing_info';
      } else if (isDeclaredUnstandardized) {
        infoStatus = 'unstandardized';
      }
    }

    let missingFormatBenefitReason: string | undefined;
    if (isStandardizedRow && !rowHasNa && (mapping.formatColumn || mapping.benefitColumn)) {
      const missingFormat = Boolean(mapping.formatColumn) && isPlaceholder(formatRaw);
      const missingBenefit = Boolean(mapping.benefitColumn) && isPlaceholder(benefitRaw);
      if (missingFormat && missingBenefit) {
        missingFormatBenefitReason =
          'SKU trạng thái Chuẩn hóa nhưng bị trống cả cột Format và Benefit';
      } else if (missingFormat) {
        missingFormatBenefitReason =
          'SKU trạng thái Chuẩn hóa nhưng bị trống cột Format';
      } else if (missingBenefit) {
        missingFormatBenefitReason =
          'SKU trạng thái Chuẩn hóa nhưng bị trống cột Benefit';
      }
    }

    return {
      rowIndex: idx + 1,
      rawRow,
      sku,
      barcode,
      imageUrl,
      formatValue,
      benefitValue,
      sourceStatusLabel: statusRaw || undefined,
      infoStatus,
      rowHasNa,
      isStandardizedRow,
      missingFormatBenefitReason,
      parsed,
      sugar: extractSugarProfile(sku, rawRow, mapping.formatColumn),
      pack: extractPackSignature(sku),
    };
  });

  // 1. Exact SKU string duplicates
  const exactMap = new Map<string, number[]>();
  for (const item of parsedList) {
    const key = normalizeTextForCompare(item.sku);
    if (!key) continue;
    const list = exactMap.get(key) || [];
    list.push(item.rowIndex);
    exactMap.set(key, list);
  }

  // 2. Duplicate Barcode detection
  const barcodeMap = new Map<string, number[]>();
  for (const item of parsedList) {
    if (!item.barcode) continue;
    const list = barcodeMap.get(item.barcode) || [];
    list.push(item.rowIndex);
    barcodeMap.set(item.barcode, list);
  }

  // 3. Internal Brand & Manufacturer Duplicate / Conflict Detection
  const brandToMfgs = new Map<string, Set<string>>();
  const mfgToBrands = new Map<string, Set<string>>();
  const allValidBrands = new Set<string>();
  const allValidMfgs = new Set<string>();
  for (const item of parsedList) {
    const b = item.parsed.brand.toUpperCase().trim();
    const m = item.parsed.manufacturer.toUpperCase().trim();
    if (!isPlaceholder(b)) {
      allValidBrands.add(b);
      if (!isPlaceholder(m)) {
        const set = brandToMfgs.get(b) || new Set<string>();
        set.add(m);
        brandToMfgs.set(b, set);
      }
    }
    if (!isPlaceholder(m)) {
      allValidMfgs.add(m);
      if (!isPlaceholder(b)) {
        const set = mfgToBrands.get(m) || new Set<string>();
        set.add(b);
        mfgToBrands.set(m, set);
      }
    }
  }

  const brandDupNeighbors = new Map<string, Set<string>>();
  const brandDupReasons = new Map<string, string>();
  const brandArr = Array.from(allValidBrands);
  const brandParent = brandArr.map((_, i) => i);
  const findBrand = (i: number): number =>
    brandParent[i] === i ? i : (brandParent[i] = findBrand(brandParent[i]));
  const unionBrand = (i: number, j: number) => {
    const pi = findBrand(i);
    const pj = findBrand(j);
    if (pi !== pj) brandParent[pi] = pj;
  };

  for (let i = 0; i < brandArr.length; i++) {
    for (let j = i + 1; j < brandArr.length; j++) {
      const b1 = brandArr[i];
      const b2 = brandArr[j];
      const check = areBrandNamesDuplicate(b1, b2);
      if (check.match) {
        unionBrand(i, j);
        const s1 = brandDupNeighbors.get(b1) || new Set<string>();
        s1.add(b2);
        brandDupNeighbors.set(b1, s1);
        const s2 = brandDupNeighbors.get(b2) || new Set<string>();
        s2.add(b1);
        brandDupNeighbors.set(b2, s2);
        brandDupReasons.set(b1, check.reason);
        brandDupReasons.set(b2, check.reason);
      }
    }
  }

  const brandClusterGroups = new Map<number, string[]>();
  brandArr.forEach((b, idx) => {
    const root = findBrand(idx);
    const arr = brandClusterGroups.get(root) || [];
    arr.push(b);
    brandClusterGroups.set(root, arr);
  });
  const brandToClusterId = new Map<string, string>();
  let brandClusterIdx = 1;
  for (const members of brandClusterGroups.values()) {
    if (members.length >= 2) {
      const id = `BR-${String(brandClusterIdx++).padStart(2, '0')}`;
      members.forEach((m) => brandToClusterId.set(m, id));
    }
  }

  const mfgDupNeighbors = new Map<string, Set<string>>();
  const mfgDupReasons = new Map<string, string>();
  const mfgArr = Array.from(allValidMfgs);
  const mfgParent = mfgArr.map((_, i) => i);
  const findMfg = (i: number): number =>
    mfgParent[i] === i ? i : (mfgParent[i] = findMfg(mfgParent[i]));
  const unionMfg = (i: number, j: number) => {
    const pi = findMfg(i);
    const pj = findMfg(j);
    if (pi !== pj) mfgParent[pi] = pj;
  };

  for (let i = 0; i < mfgArr.length; i++) {
    for (let j = i + 1; j < mfgArr.length; j++) {
      const m1 = mfgArr[i];
      const m2 = mfgArr[j];
      const check = areManufacturerNamesDuplicate(m1, m2);
      if (check.match) {
        unionMfg(i, j);
        const s1 = mfgDupNeighbors.get(m1) || new Set<string>();
        s1.add(m2);
        mfgDupNeighbors.set(m1, s1);
        const s2 = mfgDupNeighbors.get(m2) || new Set<string>();
        s2.add(m1);
        mfgDupNeighbors.set(m2, s2);
        mfgDupReasons.set(m1, check.reason);
        mfgDupReasons.set(m2, check.reason);
      }
    }
  }

  const mfgClusterGroups = new Map<number, string[]>();
  mfgArr.forEach((m, idx) => {
    const root = findMfg(idx);
    const arr = mfgClusterGroups.get(root) || [];
    arr.push(m);
    mfgClusterGroups.set(root, arr);
  });
  const mfgToClusterId = new Map<string, string>();
  let mfgClusterIdx = 1;
  for (const members of mfgClusterGroups.values()) {
    if (members.length >= 2) {
      const id = `MF-${String(mfgClusterIdx++).padStart(2, '0')}`;
      members.forEach((m) => mfgToClusterId.set(m, id));
    }
  }

  // 4. Precision Near-Duplicate Clustering (respecting sugar variants, nuts/ingredients, and pack types as DISTINCT!)
  const uniqueEntries: Array<{
    normKey: string;
    rawSku: string;
    parsed: ParsedSkuInfo;
    sugar: SugarProfile;
    pack: PackSignature;
    ingredientsKey: string;
    benefitNorm: string;
    categoryNorm: string;
    coreTokens: Set<string>;
    canonicalBrand: string;
  }> = [];
  const seenKeys = new Set<string>();

  for (const item of parsedList) {
    const key = normalizeTextForCompare(item.sku);
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);
    const brandUpper = item.parsed.brand.toUpperCase();

    let variantSource = '';
    if (item.parsed.variant && item.parsed.variant !== item.sku) {
      variantSource = item.parsed.variant;
    } else {
      // No "Brand (Mfg)" parentheses: strip Brand/Mfg names ONLY, keep all product/nut/flavor words!
      let stripped = item.sku;
      if (!isPlaceholder(item.parsed.brand)) {
        const escapedB = item.parsed.brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        stripped = stripped.replace(new RegExp(escapedB, 'gi'), ' ');
      }
      if (!isPlaceholder(item.parsed.manufacturer)) {
        const escapedM = item.parsed.manufacturer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        stripped = stripped.replace(new RegExp(escapedM, 'gi'), ' ');
      }
      variantSource = stripped;
    }

    uniqueEntries.push({
      normKey: key,
      rawSku: item.sku,
      parsed: item.parsed,
      sugar: item.sugar,
      pack: item.pack,
      ingredientsKey: extractIngredientSignature(
        item.sku,
        item.parsed.category,
        item.benefitValue
      ),
      benefitNorm: normalizeAttributeForCompare(item.benefitValue),
      categoryNorm: normalizeAttributeForCompare(
        item.parsed.category === 'Chưa phân loại' ? '' : item.parsed.category
      ),
      coreTokens: normalizeVariantTokens(variantSource),
      canonicalBrand: KNOWN_MANUFACTURER_ALIASES[brandUpper] || brandUpper,
    });
  }

  const parent = uniqueEntries.map((_, i) => i);
  const find = (i: number): number =>
    parent[i] === i ? i : (parent[i] = find(parent[i]));
  const union = (i: number, j: number) => {
    const pi = find(i);
    const pj = find(j);
    if (pi !== pj) parent[pi] = pj;
  };
  const pairReasons = new Map<string, string>();

  for (let i = 0; i < uniqueEntries.length; i++) {
    for (let j = i + 1; j < uniqueEntries.length; j++) {
      const a = uniqueEntries[i];
      const b = uniqueEntries[j];

      // RULE 0: Must belong to same brand (including formatting/typo/alias variants like VEGIMIL vs VEGEMIL, NUTI vs NUTIFOOD)
      const brandA = a.parsed.brand.toUpperCase().trim();
      const brandB = b.parsed.brand.toUpperCase().trim();
      if (isPlaceholder(brandA) || isPlaceholder(brandB)) continue;
      const sameBrand =
        brandA === brandB ||
        areBrandNamesDuplicate(brandA, brandB).match;
      if (!sameBrand) continue;

      // RULE 1: Sugar variants (Ít đường / Có đường / Không đường / Rất ít đường) are COMPLETELY DIFFERENT products!
      if (a.sugar !== b.sugar) {
        continue;
      }

      // RULE 2: Distinct nuts / grains / flavors / ingredients (e.g. óc chó vs dẻ cười vs hạnh nhân) are COMPLETELY DIFFERENT products!
      if (a.ingredientsKey !== b.ingredientsKey) {
        continue;
      }
      if (a.benefitNorm && b.benefitNorm && a.benefitNorm !== b.benefitNorm) {
        continue;
      }
      if (a.categoryNorm && b.categoryNorm && a.categoryNorm !== b.categoryNorm) {
        continue;
      }

      // RULE 3: Pack tiers (Lẻ vs Lô/Lốc 6 vs Thùng 36) and containers (Bịch vs Hộp vs Chai vs Lon vs N/A) must match strictly
      if (a.pack.comboCount !== b.pack.comboCount || a.pack.caseCount !== b.pack.caseCount) {
        continue;
      }
      if (a.pack.container !== b.pack.container) {
        continue;
      }

      // RULE 4: Numeric volume/weight must match (e.g. 400 == 400, 1l (1000) == 1000ml)
      if (
        a.pack.baseValueMlOrG !== null &&
        b.pack.baseValueMlOrG !== null &&
        a.pack.baseValueMlOrG !== b.pack.baseValueMlOrG
      ) {
        continue;
      }
      if ((a.pack.baseValueMlOrG === null) !== (b.pack.baseValueMlOrG === null)) {
        continue;
      }

      // Compare normalized variant/product tokens strictly (100% token equivalence after synonym normalization)
      const bothEmptyVariant = a.coreTokens.size === 0 && b.coreTokens.size === 0;
      const sim = bothEmptyVariant
        ? 1
        : jaccardSimilarity(a.coreTokens, b.coreTokens);
      if (sim < 0.99) continue;

      // Determine exact duplicate reason
      let reason = '';
      if (
        a.pack.baseValueMlOrG !== null &&
        b.pack.baseValueMlOrG !== null &&
        a.pack.unit !== b.pack.unit
      ) {
        // Case: 400g vs 400ml, 1000ml vs 1l, or 110 vs 110ml (lệch đơn vị!)
        reason = `Trùng sản phẩm nhưng lệch đơn vị đo (${a.pack.rawMeasure} vs ${b.pack.rawMeasure})`;
      } else if (
        a.parsed.brand.toUpperCase() !== b.parsed.brand.toUpperCase()
      ) {
        reason = `Lệch cách viết Brand (${a.parsed.brand} vs ${b.parsed.brand})`;
      } else if (
        a.parsed.manufacturer.toUpperCase() !== b.parsed.manufacturer.toUpperCase()
      ) {
        reason = `Cùng sản phẩm nhưng khác Manufacturer (${a.parsed.manufacturer} vs ${b.parsed.manufacturer})`;
      } else if (
        /\(mã\s*\d+\)/i.test(a.rawSku) ||
        /\(mã\s*\d+\)/i.test(b.rawSku)
      ) {
        reason = 'Trùng mã phân biệt nội bộ (Mã 1 / Mã 2)';
      } else if (
        a.rawSku.toLowerCase().includes('bản mới') !==
          b.rawSku.toLowerCase().includes('bản mới') ||
        a.rawSku.toLowerCase().includes('bản cũ') !==
          b.rawSku.toLowerCase().includes('bản cũ')
      ) {
        reason = 'Trùng biến thể bản cũ / bản mới';
      } else {
        reason =
          'Trùng sản phẩm do lệch cách dùng từ hoặc thứ tự từ (vd: hương/vị, socola/chocolate, đảo từ)';
      }

      union(i, j);
      pairReasons.set(a.normKey, reason);
      pairReasons.set(b.normKey, reason);
    }
  }

  const clusterGroups = new Map<number, string[]>();
  uniqueEntries.forEach((entry, idx) => {
    const root = find(idx);
    const arr = clusterGroups.get(root) || [];
    arr.push(entry.normKey);
    clusterGroups.set(root, arr);
  });

  const keyToCluster = new Map<
    string,
    { clusterId: string; peerKeys: string[]; reason: string }
  >();
  let clusterCounter = 1;
  for (const [, keys] of clusterGroups.entries()) {
    if (keys.length >= 2) {
      const clusterId = `ND-${String(clusterCounter++).padStart(2, '0')}`;
      for (const k of keys) {
        keyToCluster.set(k, {
          clusterId,
          peerKeys: keys.filter((x) => x !== k),
          reason: pairReasons.get(k) || 'Trùng sản phẩm do lệch cách dùng từ / đơn vị',
        });
      }
    }
  }

  return parsedList.map((item) => {
    const normKey = normalizeTextForCompare(item.sku);
    const auditCacheKey = buildSkuAuditKey(item.sku, item.barcode);
    const exactRows = exactMap.get(normKey) || [item.rowIndex];
    const barcodeRows = item.barcode ? barcodeMap.get(item.barcode) || [item.rowIndex] : [];
    const cluster = keyToCluster.get(normKey);
    const nearRows: number[] = [];
    if (cluster) {
      for (const pk of cluster.peerKeys) {
        const rows = exactMap.get(pk) || [];
        nearRows.push(...rows);
      }
    }

    const brandUpper = item.parsed.brand.toUpperCase().trim();
    const mfgUpper = item.parsed.manufacturer.toUpperCase().trim();
    const mfgsForBrand = brandToMfgs.get(brandUpper);
    const brandDups = brandDupNeighbors.get(brandUpper);
    const mfgDups = mfgDupNeighbors.get(mfgUpper);

    const conflictNotes: string[] = [];
    if (mfgsForBrand && mfgsForBrand.size > 1) {
      conflictNotes.push(
        `Thương hiệu ${item.parsed.brand} có ${mfgsForBrand.size} Manufacturer khác nhau trong file (${Array.from(mfgsForBrand).join(' vs ')})`
      );
    }
    if (brandDups && brandDups.size > 0) {
      const reason = brandDupReasons.get(brandUpper) || 'Trùng biến thể tên Brand';
      conflictNotes.push(
        `${reason}: "${item.parsed.brand}" trùng với "${Array.from(brandDups).join(', ')}"`
      );
    }
    if (mfgDups && mfgDups.size > 0) {
      const reason = mfgDupReasons.get(mfgUpper) || 'Trùng biến thể tên Manufacturer';
      conflictNotes.push(
        `${reason}: "${item.parsed.manufacturer}" trùng với "${Array.from(mfgDups).join(', ')}"`
      );
    }
    const internalBrandConflictReason =
      conflictNotes.length > 0 ? conflictNotes.join(' · ') : undefined;

    const internetResult = internetCache[auditCacheKey] || internetCache[normKey];
    const override = manualOverrides[item.rowIndex];

    const onlineNearRows: number[] = [];
    const validOnlinePeerNames: string[] = [];
    if (internetResult && Array.isArray(internetResult.isDuplicateOnlineWith)) {
      for (const peerSku of internetResult.isDuplicateOnlineWith) {
        if (typeof peerSku !== 'string') continue;
        const peerNorm = normalizeTextForCompare(peerSku);
        if (!peerNorm || peerNorm === normKey) continue;
        const matchedRows = exactMap.get(peerNorm) || [];
        const otherRows = matchedRows.filter((idx) => idx !== item.rowIndex);
        if (otherRows.length > 0) {
          onlineNearRows.push(...otherRows);
          validOnlinePeerNames.push(peerSku);
        }
      }
    }
    const mergedNearRows = Array.from(new Set([...nearRows, ...onlineNearRows])).sort(
      (a, b) => a - b
    );

    const issues: AuditIssueType[] = [];
    if (exactRows.length > 1) issues.push('exact_duplicate');
    if (barcodeRows.length > 1) issues.push('barcode_duplicate');
    if (cluster || onlineNearRows.length > 0) {
      issues.push('near_duplicate');
    }
    if (item.isStandardizedRow && (item.parsed.hasNaPlaceholder || item.rowHasNa)) {
      issues.push('missing_info');
    }
    if (item.missingFormatBenefitReason) issues.push('missing_format_benefit');
    if (
      (item.isStandardizedRow &&
        (item.parsed.hasSpecConflict || internetResult?.hasSpecIssue)) ||
      internetResult?.barcodeMatchStatus === 'mismatch'
    ) {
      issues.push('spec_conflict');
    }
    if (
      internetResult?.brandStatus === 'incorrect' ||
      (brandDups && brandDups.size > 0)
    ) {
      issues.push('brand_mismatch');
    }
    if (
      internetResult?.manufacturerStatus === 'incorrect' ||
      (mfgsForBrand && mfgsForBrand.size > 1) ||
      (mfgDups && mfgDups.size > 0)
    ) {
      issues.push('manufacturer_mismatch');
    }

    return {
      rowIndex: item.rowIndex,
      rawRow: item.rawRow,
      sku: item.sku,
      barcode: item.barcode,
      imageUrl: item.imageUrl,
      formatValue: item.formatValue,
      benefitValue: item.benefitValue,
      sourceStatusLabel: item.sourceStatusLabel,
      infoStatus: item.infoStatus,
      parsed: item.parsed,
      exactDuplicateCount: exactRows.length,
      exactDuplicateRows: exactRows,
      duplicateBarcodeRows: barcodeRows,
      nearDuplicateClusterId: cluster?.clusterId ?? null,
      nearDuplicateRows: mergedNearRows,
      nearDuplicateReason:
        cluster?.reason ||
        (validOnlinePeerNames.length > 0
          ? `Đối chiếu Internet phát hiện trùng với: ${Array.from(new Set(validOnlinePeerNames)).join(', ')}`
          : undefined),
      internalBrandConflictReason,
      brandDuplicateClusterId: brandToClusterId.get(brandUpper) ?? null,
      mfgDuplicateClusterId: mfgToClusterId.get(mfgUpper) ?? null,
      missingFormatBenefitReason: item.missingFormatBenefitReason,
      internetResult,
      manualMark: override?.mark ?? 'auto',
      manualNote: override?.note ?? '',
      appliedNormalizedSku: override?.normalizedSku,
      issues: Array.from(new Set(issues)),
    };
  });
}

export function extractBrandMfgDuplicateClusters(
  rows: AuditedRow[]
): BrandMfgDuplicateCluster[] {
  const clusters: BrandMfgDuplicateCluster[] = [];

  // 1. Duplicate Brand name clusters
  const brandClustersMap = new Map<string, AuditedRow[]>();
  for (const r of rows) {
    if (r.brandDuplicateClusterId) {
      const arr = brandClustersMap.get(r.brandDuplicateClusterId) || [];
      arr.push(r);
      brandClustersMap.set(r.brandDuplicateClusterId, arr);
    }
  }
  for (const [id, groupRows] of Array.from(brandClustersMap.entries()).sort((a, b) =>
    a[0].localeCompare(b[0])
  )) {
    const byBrand = new Map<string, { rows: number[]; mfgs: Set<string> }>();
    for (const r of groupRows) {
      const key = r.parsed.brand.trim();
      const entry = byBrand.get(key) || { rows: [], mfgs: new Set<string>() };
      entry.rows.push(r.rowIndex);
      if (!isPlaceholder(r.parsed.manufacturer)) entry.mfgs.add(r.parsed.manufacturer);
      byBrand.set(key, entry);
    }
    const brandNames = Array.from(byBrand.keys());
    const reason =
      groupRows
        .flatMap((r) => (r.internalBrandConflictReason || '').split(' · '))
        .find((seg) => seg.includes('Brand') && !seg.includes('Manufacturer khác nhau')) ||
      'Các tên Brand bị trùng lặp / sai chính tả / biến thể viết khác nhau';
    clusters.push({
      id,
      kind: 'duplicate_brand',
      title: `Trùng biến thể Brand: ${brandNames.join(' / ')}`,
      reason,
      variants: Array.from(byBrand.entries()).map(([name, info]) => ({
        name,
        secondaryInfo: `NSX: ${Array.from(info.mfgs).join(', ') || 'N/A'}`,
        rowIndices: info.rows,
      })),
      allRowIndices: groupRows.map((r) => r.rowIndex),
    });
  }

  // 2. Duplicate Manufacturer name clusters
  const mfgClustersMap = new Map<string, AuditedRow[]>();
  for (const r of rows) {
    if (r.mfgDuplicateClusterId) {
      const arr = mfgClustersMap.get(r.mfgDuplicateClusterId) || [];
      arr.push(r);
      mfgClustersMap.set(r.mfgDuplicateClusterId, arr);
    }
  }
  for (const [id, groupRows] of Array.from(mfgClustersMap.entries()).sort((a, b) =>
    a[0].localeCompare(b[0])
  )) {
    const byMfg = new Map<string, { rows: number[]; brands: Set<string> }>();
    for (const r of groupRows) {
      const key = r.parsed.manufacturer.trim();
      const entry = byMfg.get(key) || { rows: [], brands: new Set<string>() };
      entry.rows.push(r.rowIndex);
      if (!isPlaceholder(r.parsed.brand)) entry.brands.add(r.parsed.brand);
      byMfg.set(key, entry);
    }
    const mfgNames = Array.from(byMfg.keys());
    const reason =
      groupRows
        .flatMap((r) => (r.internalBrandConflictReason || '').split(' · '))
        .find(
          (seg) => seg.includes('Manufacturer') && !seg.includes('Manufacturer khác nhau')
        ) ||
      'Các tên Manufacturer bị trùng lặp / khác dấu / khác hậu tố hoặc sai chính tả';
    clusters.push({
      id,
      kind: 'duplicate_manufacturer',
      title: `Trùng biến thể Manufacturer: ${mfgNames.join(' / ')}`,
      reason,
      variants: Array.from(byMfg.entries()).map(([name, info]) => ({
        name,
        secondaryInfo: `Brand: ${Array.from(info.brands).join(', ') || 'N/A'}`,
        rowIndices: info.rows,
      })),
      allRowIndices: groupRows.map((r) => r.rowIndex),
    });
  }

  // 3. Same Brand mapped to multiple distinct Manufacturers
  const brandToRows = new Map<string, AuditedRow[]>();
  for (const r of rows) {
    const b = r.parsed.brand.toUpperCase().trim();
    const m = r.parsed.manufacturer.toUpperCase().trim();
    if (isPlaceholder(b) || isPlaceholder(m)) continue;
    const arr = brandToRows.get(b) || [];
    arr.push(r);
    brandToRows.set(b, arr);
  }
  let multiIdx = 1;
  for (const [, groupRows] of brandToRows.entries()) {
    const byMfg = new Map<string, number[]>();
    for (const r of groupRows) {
      const mKey = r.parsed.manufacturer.trim();
      const list = byMfg.get(mKey) || [];
      list.push(r.rowIndex);
      byMfg.set(mKey, list);
    }
    if (byMfg.size > 1) {
      const brandLabel = groupRows[0].parsed.brand;
      clusters.push({
        id: `BM-${String(multiIdx++).padStart(2, '0')}`,
        kind: 'brand_multi_manufacturer',
        title: `Brand "${brandLabel}" gán nhiều Manufacturer (${Array.from(byMfg.keys()).join(' vs ')})`,
        reason: `Cùng một thương hiệu nhưng đang khai báo ${byMfg.size} Manufacturer khác nhau trong file`,
        variants: Array.from(byMfg.entries()).map(([mfgName, rowIds]) => ({
          name: mfgName,
          secondaryInfo: `Brand: ${brandLabel}`,
          rowIndices: rowIds,
        })),
        allRowIndices: groupRows.map((r) => r.rowIndex),
      });
    }
  }

  return clusters;
}

export function getRowFinalStatusLabel(row: AuditedRow): string {
  if (row.manualMark === 'marked_valid') return 'Đã duyệt thủ công (Hợp lệ)';
  if (row.manualMark === 'marked_issue') return 'Đánh dấu lỗi (Thủ công)';
  if (row.issues.length === 0) {
    if (row.infoStatus === 'missing_info') {
      return 'Thiếu thông tin (Không tính lỗi)';
    }
    if (row.infoStatus === 'unstandardized') {
      return 'Chưa chuẩn hóa (Không tính lỗi thiếu thông tin)';
    }
    return row.internetResult
      ? 'Hợp lệ (Đã đối chiếu Internet)'
      : 'Không phát hiện trùng (Chưa đối chiếu Internet)';
  }
  const labels: string[] = [];
  if (row.issues.includes('exact_duplicate')) labels.push('Trùng SKU chính xác');
  if (row.issues.includes('barcode_duplicate')) labels.push('Trùng mã Barcode');
  if (row.issues.includes('near_duplicate')) labels.push('Trùng do lệch từ/đơn vị');
  if (row.issues.includes('brand_mismatch')) labels.push('Trùng/Sai Brand');
  if (row.issues.includes('manufacturer_mismatch')) labels.push('Trùng/Sai Manufacturer');
  if (row.issues.includes('spec_conflict')) labels.push('Lệch Barcode / Quy cách');
  if (row.issues.includes('missing_info')) {
    labels.push('Lỗi thiếu thông tin (Chuẩn hóa)');
  }
  if (row.issues.includes('missing_format_benefit')) {
    if (row.missingFormatBenefitReason?.includes('cả cột Format và Benefit')) {
      labels.push('Thiếu Format & Benefit');
    } else if (row.missingFormatBenefitReason?.includes('Format')) {
      labels.push('Thiếu cột Format');
    } else {
      labels.push('Thiếu cột Benefit');
    }
  }
  return labels.join(' | ');
}

export const AUDIT_EXPORT_HEADERS = [
  'Đánh dấu kiểm tra',
  'Loại phát hiện',
  'Kiểm tra Format - Benefit',
  'Số lần xuất hiện SKU',
  'Các dòng trùng lặp',
  'Các dòng trùng Barcode',
  'Nhóm gần giống',
  'Đối chiếu Barcode Internet',
  'Brand trong file',
  'Brand chuẩn (Internet)',
  'Manufacturer trong file',
  'Manufacturer chuẩn (Internet)',
  'SKU đề xuất chuẩn hóa',
  'Ghi chú & Nguồn đối chiếu',
];

export function buildAuditExportValues(row: AuditedRow): (string | number)[] {
  const hasFlag =
    row.manualMark === 'marked_issue' ||
    (row.manualMark !== 'marked_valid' && row.issues.length > 0);
  const flagMark = hasFlag
    ? 'CẦN KIỂM TRA / ĐÁNH DẤU'
    : row.infoStatus === 'missing_info'
      ? 'THIẾU THÔNG TIN'
      : row.infoStatus === 'unstandardized'
        ? 'CHƯA CHUẨN HÓA'
        : 'HỢP LỆ';
  const issueLabel = getRowFinalStatusLabel(row);

  let formatBenefitStatus = 'Đầy đủ';
  if (row.missingFormatBenefitReason) {
    if (row.missingFormatBenefitReason.includes('cả cột Format và Benefit')) {
      formatBenefitStatus = 'THIẾU: Format & Benefit';
    } else if (row.missingFormatBenefitReason.includes('Format')) {
      formatBenefitStatus = 'THIẾU: Format';
    } else {
      formatBenefitStatus = 'THIẾU: Benefit';
    }
  } else if (row.infoStatus === 'missing_info' || row.infoStatus === 'unstandardized') {
    formatBenefitStatus = 'Bỏ qua (Không phải trạng thái Chuẩn hóa)';
  } else if (row.parsed.hasNaPlaceholder) {
    formatBenefitStatus = 'Bỏ qua (Dòng có N/A)';
  } else if (!row.formatValue || !row.benefitValue) {
    formatBenefitStatus = 'Bỏ qua (Không ánh xạ cột)';
  }

  const dupRowsStr =
    row.exactDuplicateRows.length > 1
      ? `Dòng ${row.exactDuplicateRows.join(', ')}`
      : '-';

  const dupBarcodeStr =
    row.duplicateBarcodeRows.length > 1
      ? `Dòng ${row.duplicateBarcodeRows.join(', ')}`
      : '-';

  const clusterStr = row.nearDuplicateClusterId
    ? `${row.nearDuplicateClusterId} (Dòng ${row.nearDuplicateRows.join(', ')})`
    : row.nearDuplicateRows.length > 0
      ? `Internet (Dòng ${row.nearDuplicateRows.join(', ')})`
      : '-';

  const barcodeCheckStr = !row.barcode
    ? 'Không có Barcode'
    : row.internetResult?.barcodeMatchStatus === 'matched'
      ? `Khớp (${row.internetResult.barcodeProductInfo || 'OK'})`
      : row.internetResult?.barcodeMatchStatus === 'mismatch'
        ? `LỆCH (${row.internetResult.barcodeProductInfo || 'Không khớp'})`
        : row.internetResult?.barcodeMatchStatus === 'not_found'
          ? 'Không tìm thấy trên web'
          : 'Chưa kiểm tra';

  const verifiedBrand = row.internetResult?.verifiedBrand || '-';
  const verifiedMfg = row.internetResult?.verifiedManufacturer || '-';
  const suggestedSku =
    row.appliedNormalizedSku || row.internetResult?.verifiedProductName || '-';

  const notes: string[] = [];
  if (row.manualNote) notes.push(`[Ghi chú] ${row.manualNote}`);
  if (row.infoStatus === 'missing_info') {
    notes.push('Trạng thái Thiếu thông tin (bỏ qua lỗi Format/Benefit, không tính là lỗi)');
  } else if (row.infoStatus === 'unstandardized') {
    notes.push('Trạng thái Chưa chuẩn hóa (bỏ qua lỗi thiếu thông tin / Format-Benefit)');
  }
  if (row.missingFormatBenefitReason) notes.push(row.missingFormatBenefitReason);
  if (row.internalBrandConflictReason) notes.push(row.internalBrandConflictReason);
  if (row.parsed.specConflictReason && row.issues.includes('spec_conflict')) {
    notes.push(row.parsed.specConflictReason);
  }
  if (row.nearDuplicateReason) notes.push(row.nearDuplicateReason);
  if (row.internetResult?.explanationVi) notes.push(row.internetResult.explanationVi);
  if (row.internetResult?.sources?.length) {
    notes.push(
      `Nguồn: ${row.internetResult.sources
        .slice(0, 3)
        .map((s) => s.uri)
        .join(' ; ')}`
    );
  }

  return [
    flagMark,
    issueLabel,
    formatBenefitStatus,
    row.exactDuplicateCount,
    dupRowsStr,
    dupBarcodeStr,
    clusterStr,
    barcodeCheckStr,
    row.parsed.brand,
    verifiedBrand,
    row.parsed.manufacturer,
    verifiedMfg,
    suggestedSku,
    notes.join(' | ') || '-',
  ];
}

export function exportMarkedExcel(
  headers: string[],
  rows: AuditedRow[],
  fileNameBase: string
): void {
  const fullHeaders = [...headers, ...AUDIT_EXPORT_HEADERS];
  const mainSheetData: (string | number)[][] = [
    fullHeaders,
    ...rows.map((r) => [
      ...headers.map((h) => r.rawRow[h] ?? ''),
      ...buildAuditExportValues(r),
    ]),
  ];

  const flaggedRows = rows.filter(
    (r) =>
      r.manualMark === 'marked_issue' ||
      (r.manualMark !== 'marked_valid' && r.issues.length > 0)
  );
  const summaryData: (string | number)[][] = [
    [
      'Dòng #',
      'Mã barcode',
      'SKU gốc',
      'Đánh dấu',
      'Số lần xuất hiện',
      'Brand (File -> Internet)',
      'Manufacturer (File -> Internet)',
      'SKU đề xuất chuẩn hóa',
      'Giải thích chi tiết',
    ],
    ...flaggedRows.map((r) => [
      r.rowIndex,
      r.barcode || '-',
      r.sku,
      getRowFinalStatusLabel(r),
      r.exactDuplicateCount,
      `${r.parsed.brand} -> ${r.internetResult?.verifiedBrand || '?'}`,
      `${r.parsed.manufacturer} -> ${r.internetResult?.verifiedManufacturer || '?'}`,
      r.appliedNormalizedSku || r.internetResult?.verifiedProductName || '-',
      r.internetResult?.explanationVi ||
        r.missingFormatBenefitReason ||
        r.internalBrandConflictReason ||
        r.nearDuplicateReason ||
        r.parsed.specConflictReason ||
        '-',
    ]),
  ];

  const wb = XLSX.utils.book_new();
  const wsMain = XLSX.utils.aoa_to_sheet(mainSheetData);
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryData);
  XLSX.utils.book_append_sheet(wb, wsMain, 'Du_lieu_da_danh_dau');
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Tong_hop_loi_trung');

  const safeName = fileNameBase.replace(/\.[^.]+$/, '') || 'sku_audit';
  XLSX.writeFile(wb, `${safeName}_da_danh_dau.xlsx`);
}

import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs/promises';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const PORT = 3000;
const app = express();
app.use(express.json({ limit: '5mb' }));

let cachedAiClient: GoogleGenAI | null = null;
function getAiClient(): GoogleGenAI {
  if (!cachedAiClient) {
    cachedAiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAiClient;
}

interface AuditRequestItem {
  skuKey: string;
  sku: string;
  barcode?: string;
  parsedBrand: string;
  parsedManufacturer: string;
  categoryHint?: string;
  sourceStatus?: string;
  internalConflict?: string;
}

interface RawGeminiAuditItem {
  skuKey?: string;
  brandStatus?: string;
  manufacturerStatus?: string;
  barcodeMatchStatus?: string;
  barcodeProductInfo?: string;
  verifiedBrand?: string;
  verifiedManufacturer?: string;
  verifiedProductName?: string;
  isDuplicateOnlineWith?: string[];
  hasSpecIssue?: boolean;
  explanationVi?: string;
  confidence?: string;
}

interface BarcodeLookupEvidence {
  barcode: string;
  found: boolean;
  productName: string;
  brands: string;
  ownerOrManufacturer: string;
  quantity: string;
  sourceUrl: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function lookupBarcodeOpenFoodFacts(
  barcode: string
): Promise<BarcodeLookupEvidence | null> {
  const clean = barcode.replace(/\s+/g, '').trim();
  if (!/^\d{8,14}$/.test(clean)) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${clean}.json?fields=product_name,product_name_vi,brands,brand_owner,manufacturing_places,quantity`,
      { signal: controller.signal }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      status?: number;
      product?: {
        product_name?: string;
        product_name_vi?: string;
        brands?: string;
        brand_owner?: string;
        manufacturing_places?: string;
        quantity?: string;
      };
    };
    if (data?.status !== 1 || !data.product) return null;
    const p = data.product;
    const productName = (p.product_name_vi || p.product_name || '').trim();
    const brands = (p.brands || '').trim();
    const ownerOrManufacturer = (p.brand_owner || p.manufacturing_places || '').trim();
    const quantity = (p.quantity || '').trim();
    if (!productName && !brands) return null;

    return {
      barcode: clean,
      found: true,
      productName,
      brands,
      ownerOrManufacturer,
      quantity,
      sourceUrl: `https://world.openfoodfacts.org/product/${clean}`,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function extractJsonArray(text: string): RawGeminiAuditItem[] {
  const cleaned = text.trim();
  const fencedMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : cleaned;

  try {
    const parsed = JSON.parse(candidate);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && Array.isArray(parsed.results)) return parsed.results;
  } catch {
    const firstBracket = candidate.indexOf('[');
    const lastBracket = candidate.lastIndexOf(']');
    if (firstBracket >= 0 && lastBracket > firstBracket) {
      try {
        const sliced = candidate.slice(firstBracket, lastBracket + 1);
        const parsed = JSON.parse(sliced);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // ignore and fall through
      }
    }
  }
  return [];
}

function normalizeSkuForLookup(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSimpleSugarTag(s: string): string {
  const t = normalizeSkuForLookup(s);
  if (/\bkhông bổ sung đường\b/i.test(t)) return 'no_added_sugar';
  if (/\brất ít đường\b/i.test(t)) return 'very_low_sugar';
  if (/\b(không đường|unsweetened|no sugar|sugar free)\b/i.test(t)) return 'no_sugar';
  if (/\b(ít đường|ít ngọt|less sugar)\b/i.test(t)) return 'low_sugar';
  if (/\b(có đường)\b/i.test(t)) return 'with_sugar';
  return 'unspecified';
}

const SERVER_DISTINCT_NUTS = [
  /\bdẻ\s*cười\b|\bpistachio\b/i,
  /\bóc\s*chó\b|\bwalnut\b/i,
  /\bhạnh\s*nhân\b|\balmond\b/i,
  /\bmắc\s*ca\b|\bmacca\b|\bmacadamia\b/i,
  /\bhạt\s*điều\b|\bcashew\b/i,
  /\byến\s*mạch\b|\boat\b/i,
  /\bmè\s*đen\b|\bvừng\s*đen\b/i,
  /\bđậu\s*đen\b/i,
  /\bđậu\s*xanh\b/i,
  /\bđậu\s*đỏ\b/i,
  /\bphô\s*mai\b|\bcheese\b/i,
  /\bcà\s*phê\b|\bcoffee\b/i,
  /\bsocola\b|\bchocolate\b/i,
  /\btrà\s*xanh\b|\bmatcha\b/i,
];

function extractDistinctIngredientTags(s: string): string {
  const t = normalizeSkuForLookup(s);
  return SERVER_DISTINCT_NUTS.map((re, idx) => (re.test(t) ? String(idx) : ''))
    .filter(Boolean)
    .join('|');
}

function extractBaseMeasureValues(s: string): string {
  const t = normalizeSkuForLookup(s);
  const matches =
    t.match(/(?<!\p{L})\d+(?:[.,]\d+)?\s*(?:ml|l|lít|g|gr|gam|kg)(?![\p{L}\p{N}])/giu) ||
    [];
  return matches
    .map((m) => {
      const p = m.match(/(\d+(?:[.,]\d+)?)\s*(ml|l|lít|g|gr|gam|kg)/i);
      if (!p) return m;
      const num = parseFloat(p[1].replace(',', '.'));
      const u = p[2].toLowerCase();
      if (u === 'l' || u === 'lít' || u === 'kg') return String(Math.round(num * 1000));
      return String(Math.round(num));
    })
    .sort()
    .join('|');
}

function sanitizeOnlineDuplicates(
  candidates: unknown,
  selfSku: string,
  allSkusContext?: string[]
): string[] {
  if (!Array.isArray(candidates) || !Array.isArray(allSkusContext)) return [];
  const selfNorm = normalizeSkuForLookup(selfSku);
  const contextLookup = new Map<string, string>();
  for (const ctx of allSkusContext) {
    const norm = normalizeSkuForLookup(ctx);
    if (norm && norm !== selfNorm) {
      contextLookup.set(norm, ctx);
    }
  }

  const selfSugar = extractSimpleSugarTag(selfSku);
  const selfIng = extractDistinctIngredientTags(selfSku);
  const selfMeasure = extractBaseMeasureValues(selfSku);
  const selfHasCombo = /\blô\/lốc|\blốc\b/i.test(selfSku);
  const selfHasCase = /\bthùng\b/i.test(selfSku);

  const validPeers: string[] = [];
  const seen = new Set<string>();

  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    const norm = normalizeSkuForLookup(trimmed);
    if (
      !norm ||
      norm === selfNorm ||
      /^(không|khong|none|null|n\/a|no|0|-+)$/i.test(norm) ||
      norm.includes('không có') ||
      norm.includes('không trùng')
    ) {
      continue;
    }

    const matchedCtx = contextLookup.get(norm);
    if (!matchedCtx) {
      // Discard strings that do not correspond to any actual SKU in the user's file
      continue;
    }

    // Enforce variant separation rules (sugar, nuts/ingredients, volume, pack tier)
    if (extractSimpleSugarTag(matchedCtx) !== selfSugar) continue;
    if (extractDistinctIngredientTags(matchedCtx) !== selfIng) continue;
    const peerMeasure = extractBaseMeasureValues(matchedCtx);
    if (selfMeasure && peerMeasure && selfMeasure !== peerMeasure) continue;
    if (/\blô\/lốc|\blốc\b/i.test(matchedCtx) !== selfHasCombo) continue;
    if (/\bthùng\b/i.test(matchedCtx) !== selfHasCase) continue;

    if (!seen.has(norm)) {
      seen.add(norm);
      validPeers.push(matchedCtx);
    }
  }

  return validPeers;
}

function formatGeminiErrorVi(err: any): { status: number; message: string } {
  const rawMessage = String(err?.message || '');
  const numericStatus = Number(err?.status) || 500;

  if (
    numericStatus === 429 ||
    rawMessage.includes('429') ||
    rawMessage.includes('RESOURCE_EXHAUSTED')
  ) {
    return {
      status: 429,
      message:
        'Gemini API đã vượt hạn mức sử dụng (429 RESOURCE_EXHAUSTED). Vui lòng đợi 1 phút rồi thử lại với từng nhóm nhỏ, hoặc kiểm tra/chọn API Key có bật thanh toán (Billing) trong bảng Settings > Secrets.',
    };
  }

  if (
    numericStatus === 403 ||
    numericStatus === 401 ||
    rawMessage.includes('PERMISSION_DENIED') ||
    rawMessage.includes('API_KEY_INVALID')
  ) {
    return {
      status: numericStatus === 401 ? 401 : 403,
      message:
        'API Key Gemini chưa hợp lệ hoặc thiếu quyền truy cập (403 PERMISSION_DENIED). Vui lòng kiểm tra cấu hình GEMINI_API_KEY trong Settings > Secrets.',
    };
  }

  if (numericStatus === 404 || rawMessage.includes('NOT_FOUND')) {
    return {
      status: 404,
      message:
        'Model Gemini được yêu cầu hiện không khả dụng trên tài khoản này (404 NOT_FOUND). Vui lòng thử lại.',
    };
  }

  return {
    status: numericStatus >= 400 && numericStatus < 600 ? numericStatus : 500,
    message:
      'Không thể hoàn tất đối chiếu Internet qua Gemini API. Vui lòng thử lại sau ít giây.',
  };
}

const modeCooldownUntil = new Map<string, number>();

async function generateAuditWithFallback(prompt: string) {
  const attempts: Array<{ key: string; model: string; useSearch: boolean }> = [
    { key: 'h2-search', model: 'gemini-4-hydrogen', useSearch: true },
    { key: 'lite-search', model: 'gemini-3.1-flash-lite', useSearch: true },
    { key: 'lite-json', model: 'gemini-3.1-flash-lite', useSearch: false },
  ];

  const now = Date.now();
  const activeAttempts = attempts.filter(
    (a) => (modeCooldownUntil.get(a.key) || 0) <= now
  );
  const candidateQueue = activeAttempts.length > 0 ? activeAttempts : [attempts[2]];

  let lastError: any = null;
  for (let i = 0; i < candidateQueue.length; i++) {
    const attempt = candidateQueue[i];
    try {
      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: prompt,
        config: attempt.useSearch
          ? { tools: [{ googleSearch: {} }] }
          : { responseMimeType: 'application/json' },
      });
      return { response, usedSearch: attempt.useSearch, model: attempt.model };
    } catch (err: any) {
      lastError = err;
      const status = Number(err?.status) || 0;
      const msg = String(err?.message || '');
      const isQuotaOrUnavailable =
        status === 429 ||
        status === 404 ||
        status === 503 ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('NOT_FOUND');

      if (!isQuotaOrUnavailable) {
        throw err;
      }
      if (status === 429 || msg.includes('RESOURCE_EXHAUSTED')) {
        modeCooldownUntil.set(attempt.key, Date.now() + 60_000);
      }
      if (i < candidateQueue.length - 1) {
        await sleep(500);
      }
    }
  }

  throw lastError;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/sample-dataset', async (_req, res) => {
  try {
    const samplePath = path.resolve(
      process.cwd(),
      'public/assets/aistudio/S_a___u_n_nh_fb09340e'
    );
    const content = await fs.readFile(samplePath, 'utf-8');
    res.type('text/csv; charset=utf-8').send(content);
  } catch (err: any) {
    res.status(404).json({
      error: err?.message || 'Không tìm thấy file dữ liệu mẫu đính kèm.',
    });
  }
});

app.post('/api/audit-skus', async (req, res) => {
  try {
    const { items, allSkusContext, allBrandMfgContext } = req.body as {
      items?: AuditRequestItem[];
      allSkusContext?: string[];
      allBrandMfgContext?: string[];
    };

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Danh sách SKU cần kiểm tra đang trống.' });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        error:
          'Thiếu GEMINI_API_KEY trên máy chủ. Vui lòng kiểm tra cấu hình trong Settings > Secrets.',
      });
    }

    // Pre-fetch direct open barcode evidence in parallel where barcodes exist
    const barcodeEvidenceMap = new Map<string, BarcodeLookupEvidence>();
    const uniqueBarcodes = Array.from(
      new Set(items.map((it) => (it.barcode || '').trim()).filter(Boolean))
    );
    if (uniqueBarcodes.length > 0) {
      const lookups = await Promise.all(
        uniqueBarcodes.map((bc) => lookupBarcodeOpenFoodFacts(bc))
      );
      for (const evidence of lookups) {
        if (evidence) {
          barcodeEvidenceMap.set(evidence.barcode, evidence);
        }
      }
    }

    const enrichedItems = items.map((it) => ({
      ...it,
      openFoodFactsEvidence: it.barcode
        ? barcodeEvidenceMap.get(it.barcode.trim()) || null
        : null,
    }));

    const contextSummary = Array.isArray(allSkusContext)
      ? Array.from(new Set(allSkusContext)).slice(0, 400).join('\n- ')
      : '';

    const brandMfgSummary = Array.isArray(allBrandMfgContext)
      ? allBrandMfgContext.slice(0, 150).join(', ')
      : '';

    const prompt = `Bạn là chuyên gia kiểm định dữ liệu danh mục sản phẩm (SKU Master Data & FMCG Việt Nam/Quốc tế).
Hãy tra cứu Google Search và kết hợp dữ liệu barcode thực tế để xác minh cho từng SKU dưới đây theo ĐÚNG các nguyên tắc sau:

1. **ƯU TIÊN TRA CỨU THEO BARCODE (nếu trường "barcode" có giá trị)**:
   - Kiểm tra trường \`openFoodFactsEvidence\` (nếu có) và tìm kiếm chính xác mã vạch đó trên Google (EAN-13/GTIN).
   - Xác định sản phẩm thực tế của mã barcode đó là gì (tên sản phẩm, thương hiệu, nhà sản xuất, độ đường, dung tích/trọng lượng) và đối chiếu xem có khớp với chuỗi SKU trong file không ("barcodeMatchStatus": "matched" | "mismatch" | "not_found"). Nếu không có barcode thì trả "no_barcode".

2. **THƯƠNG HIỆU (Brand) & NHÀ SẢN XUẤT (Manufacturer) — KIỂM TRA SAI & TRÙNG TÊN**:
   - Kiểm tra lỗi chính tả hoặc trùng lặp tên Brand / Manufacturer so với các Brand / Manufacturer khác trong file (vd: \`VEGIMIL\` trùng/lỗi chính tả của \`VEGEMIL\`; \`NUTI\` trùng/viết tắt của \`NUTIFOOD\`; \`THÁI SƠN FOOD\` trùng \`THÁI SƠN FOODS\`; \`DR.CHUNG'S FOOD\` trùng \`DR. CHUNG'S FOODS\`; \`CG FOOD\` trùng \`CGFOOD\`; thiếu dấu tiếng Việt; tên kèm chú thích ngoặc đơn như \`DAVI'S (DAVIS)\`).
   - Nếu \`parsedBrand\` hoặc \`parsedManufacturer\` là biến thể trùng lặp/viết sai chính tả/viết tắt không đồng nhất của một Brand/NSX chuẩn khác (hoặc bị đánh dấu trong \`internalConflict\`), hãy đặt \`brandStatus\` (hoặc \`manufacturerStatus\`) = \`"incorrect"\`, điền tên chuẩn thống nhất vào \`verifiedBrand\` / \`verifiedManufacturer\`, và ghi rõ trong \`explanationVi\`.
   - Kiểm tra xem Manufacturer có bị ghi nhầm thành tên Brand không (vd: VEGEMIL thuộc DR. CHUNG'S FOOD; HERSHEY'S Soyfresh tại châu Á do LAM SOON sản xuất; VITAMILK thuộc GREEN SPOT Thái Lan; FAMI thuộc VINASOY; GOLDSOY & SUPER SOY thuộc VINAMILK; NUTI & NUVI thuộc NUTIFOOD; ICHIBAN thuộc BJC...). Lưu ý các Brand độc lập cùng công ty mẹ (vd: \`GOLDSOY\` vs \`SUPER SOY\` thuộc VINAMILK; \`NUTI\` vs \`NUVI\` thuộc NUTIFOOD; \`JOE\` vs \`YOO MILK\` thuộc THÁI SƠN FOODS) KHÔNG phải trùng Brand.

3. **NGUYÊN TẮC PHÂN BIỆT BIẾN THỂ & TRÙNG LẶP SKU**:
   - **KHÔNG BAO GIỜ coi là trùng lặp** nếu khác độ đường (\`Có đường\`, \`Ít đường\`, \`Rất ít đường\`, \`Không đường\`, \`Không bổ sung đường\`), khác loại hạt/nguyên liệu/hương vị (\`óc chó\`, \`dẻ cười\`, \`hạnh nhân\`, \`mắc ca\`, \`hạt điều\`, \`yến mạch\`, \`mè đen\`, \`đậu đen\`, \`đậu xanh\`, \`đậu đỏ\`... là các sản phẩm HOÀN TOÀN KHÁC NHAU), hoặc khác bao bì/quy cách (\`Bịch\`, \`Hộp giấy\`, \`Chai\`, \`Lon\`, \`Lẻ\` / \`Lốc\` / \`Thùng\`).
   - **CHỈ ĐÁNH DẤU TRÙNG LẶP** trong các trường hợp:
     a) Lệch đơn vị đo trên cùng độ lớn (ví dụ: \`sữa vinamilk 400g\` vs \`sữa vinamilk 400ml\`, hoặc \`110\` thiếu \`ml\` vs \`110ml\`).
     b) Lệch cách dùng từ / đồng nghĩa / đảo thứ tự từ (ví dụ: \`sữa tươi abc hương dâu\` vs \`sữa tươi abc vị dâu\`, \`socola\` vs \`chocolate\`, \`Cao Canxi (Ít Đường)\` vs \`Ít Đường - Cao Canxi\`).
     c) Sai chính tả tên Brand/Sản phẩm so với một SKU khác trong danh sách.

Danh sách các Brand (Manufacturer) đang xuất hiện trong file để đối chiếu trùng lặp/sai chính tả:
${brandMfgSummary || '(Không có)'}

Danh sách các SKU trong file để đối chiếu trùng lặp ngữ nghĩa:
- ${contextSummary}

Danh sách ${enrichedItems.length} SKU cần thẩm định chi tiết trong lượt này:
${JSON.stringify(enrichedItems, null, 2)}

Trả về DUY NHẤT một mảng JSON hợp lệ (không kèm văn bản giải thích ngoài JSON) theo đúng cấu trúc mỗi phần tử:
{
  "skuKey": "<giá trị skuKey y hệt đầu vào>",
  "brandStatus": "correct" | "incorrect" | "uncertain" | "missing",
  "manufacturerStatus": "correct" | "incorrect" | "uncertain" | "missing",
  "barcodeMatchStatus": "matched" | "mismatch" | "not_found" | "no_barcode",
  "barcodeProductInfo": "<Tên sản phẩm thực tế tìm được theo mã barcode, hoặc để trống nếu không có barcode>",
  "verifiedBrand": "<Tên Brand chuẩn thực tế>",
  "verifiedManufacturer": "<Tên Nhà sản xuất / Tập đoàn sở hữu chuẩn thực tế>",
  "verifiedProductName": "<Tên SKU chuẩn hóa đề xuất đầy đủ>",
  "isDuplicateOnlineWith": ["<CHỈ copy nguyên văn chuỗi SKU khác đang có trong 'Danh sách các SKU trong file' nếu thực sự trùng; nếu không có thì BẮT BUỘC trả mảng rỗng [] — KHÔNG điền chính SKU đang xét và KHÔNG ghi 'Không có'>"],
  "hasSpecIssue": "<boolean: CHỈ đặt true nếu sourceStatus là 'Chuẩn hóa' (hoặc trống) mà bị thiếu/sai quy cách dung tích; nếu sourceStatus là 'Thiếu thông tin' / 'Chưa chuẩn hóa' / 'Không xác định' thì đặt false>",
  "explanationVi": "<Giải thích ngắn gọn bằng tiếng Việt kết quả tra cứu theo barcode & internet>",
  "confidence": "high" | "medium" | "low"
}`;

    const { response, model, usedSearch } = await generateAuditWithFallback(prompt);

    const rawText = response.text || '[]';
    const parsedItems = extractJsonArray(rawText);

    const groundingChunks =
      response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const batchSources: Array<{ title: string; uri: string }> = [];
    const seenUris = new Set<string>();
    for (const chunk of groundingChunks) {
      const uri = chunk.web?.uri;
      const title = chunk.web?.title || uri || 'Nguồn web';
      if (uri && !seenUris.has(uri)) {
        seenUris.add(uri);
        batchSources.push({ title, uri });
      }
    }

    const nowIso = new Date().toISOString();
    const results = items.map((input) => {
      const found = parsedItems.find(
        (p) =>
          p.skuKey === input.skuKey ||
          (p.skuKey && p.skuKey.toLowerCase() === input.skuKey.toLowerCase())
      );

      const normalizeStatus = (
        s?: string
      ): 'correct' | 'incorrect' | 'uncertain' | 'missing' => {
        if (s === 'correct' || s === 'incorrect' || s === 'uncertain' || s === 'missing') {
          return s;
        }
        return 'uncertain';
      };

      const normalizeBarcodeStatus = (
        s?: string
      ): 'matched' | 'mismatch' | 'not_found' | 'no_barcode' => {
        if (!input.barcode) return 'no_barcode';
        if (s === 'matched' || s === 'mismatch' || s === 'not_found' || s === 'no_barcode') {
          return s;
        }
        return 'not_found';
      };

      const normalizeConfidence = (c?: string): 'high' | 'medium' | 'low' => {
        if (c === 'high' || c === 'medium' || c === 'low') return c;
        return 'medium';
      };

      const brandToken = input.parsedBrand.toLowerCase();
      const barcodeToken = (input.barcode || '').toLowerCase();
      const matchedSources = batchSources.filter((s) => {
        const t = s.title.toLowerCase();
        const u = s.uri.toLowerCase();
        return (
          (barcodeToken && (t.includes(barcodeToken) || u.includes(barcodeToken))) ||
          (brandToken &&
            brandToken !== 'n/a' &&
            (t.includes(brandToken) || u.includes(brandToken)))
        );
      });

      const sources =
        matchedSources.length > 0
          ? matchedSources.slice(0, 4)
          : batchSources.slice(0, 3);

      const offEvidence = input.barcode
        ? barcodeEvidenceMap.get(input.barcode.trim())
        : undefined;
      if (offEvidence && !sources.some((s) => s.uri === offEvidence.sourceUrl)) {
        sources.unshift({
          title: `OpenFoodFacts Barcode ${offEvidence.barcode}`,
          uri: offEvidence.sourceUrl,
        });
      }

      return {
        skuKey: input.skuKey,
        brandStatus: normalizeStatus(found?.brandStatus),
        manufacturerStatus: normalizeStatus(found?.manufacturerStatus),
        barcodeMatchStatus: normalizeBarcodeStatus(found?.barcodeMatchStatus),
        barcodeProductInfo:
          found?.barcodeProductInfo || offEvidence?.productName || '',
        verifiedBrand:
          found?.verifiedBrand ||
          offEvidence?.brands ||
          input.parsedBrand ||
          'Chưa xác định',
        verifiedManufacturer:
          found?.verifiedManufacturer ||
          offEvidence?.ownerOrManufacturer ||
          input.parsedManufacturer ||
          'Chưa xác định',
        verifiedProductName: found?.verifiedProductName || input.sku,
        isDuplicateOnlineWith: sanitizeOnlineDuplicates(
          found?.isDuplicateOnlineWith,
          input.sku,
          allSkusContext
        ),
        hasSpecIssue: Boolean(found?.hasSpecIssue),
        explanationVi:
          found?.explanationVi ||
          'Đã tra cứu thông tin trên internet nhưng chưa đủ dữ liệu kết luận chi tiết.',
        confidence: normalizeConfidence(found?.confidence),
        sources,
        checkedAt: nowIso,
      };
    });

    res.json({
      results,
      totalSources: batchSources.length,
      modelUsed: model,
      usedSearch,
    });
  } catch (err: any) {
    console.error('Error in /api/audit-skus:', err);
    const formatted = formatGeminiErrorVi(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vitePromise = createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    app.use((req, res, next) => {
      vitePromise
        .then((vite) => vite.middlewares(req, res, next))
        .catch(next);
    });
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SKU Audit Studio server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SKU Audit Studio server:', err);
  process.exit(1);
});

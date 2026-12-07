import { executeSkuAudit } from './_auditCore.js';

async function readSafeBody(req: any): Promise<unknown> {
  if (req.body !== undefined && req.body !== null) {
    if (Buffer.isBuffer(req.body)) {
      return req.body.toString('utf-8');
    }
    return req.body;
  }

  if (typeof req.on === 'function') {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    }
    return Buffer.concat(chunks).toString('utf-8');
  }

  return {};
}

export default async function handler(req: any, res: any) {
  try {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Phương thức không hợp lệ. Chỉ hỗ trợ POST.' });
      return;
    }

    const body = await readSafeBody(req);
    const result = await executeSkuAudit(body);
    res.status(result.status).json(result.body);
  } catch (err: any) {
    console.error('Unhandled error in /api/audit-skus:', err);
    const msg = String(err?.message || 'Lỗi không xác định trên Vercel Serverless Function.');
    res.status(500).json({
      error: `Lỗi máy chủ /api/audit-skus: ${msg}`,
    });
  }
}

import { executeSkuAudit } from '../server/auditCore';

export default async function handler(req: any, res: any) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Phương thức không hợp lệ. Chỉ hỗ trợ POST.' });
    return;
  }

  const result = await executeSkuAudit(req.body);
  res.status(result.status).json(result.body);
}

import path from 'path';
import fs from 'fs/promises';

export default async function handler(_req: any, res: any) {
  try {
    const samplePath = path.resolve(
      process.cwd(),
      'public/assets/aistudio/S_a___u_n_nh_fb09340e'
    );
    const content = await fs.readFile(samplePath, 'utf-8');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.status(200).send(content);
  } catch (err: any) {
    res.status(404).json({
      error: err?.message || 'Không tìm thấy file dữ liệu mẫu đính kèm.',
    });
  }
}

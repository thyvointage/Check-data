import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs/promises';
import dotenv from 'dotenv';
import { executeSkuAudit } from './api/_auditCore.js';

dotenv.config();

const PORT = 3000;
const app = express();
app.use(express.json({ limit: '5mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, runtime: 'express' });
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
  const result = await executeSkuAudit(req.body);
  res.status(result.status).json(result.body);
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

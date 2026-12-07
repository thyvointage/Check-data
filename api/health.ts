export default function handler(_req: any, res: any) {
  res.status(200).json({
    ok: true,
    runtime: 'vercel',
    hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
    nodeVersion: process.version,
  });
}

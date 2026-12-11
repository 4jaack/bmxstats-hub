export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ feature: null });
  }
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) return res.status(503).json({ feature: null });

  try {
    const response = await fetch(`${base}/rest/v1/rpc/get_daily_ffc_feature`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return res.status(502).json({ feature: null });
    return res.status(200).json({ feature: await response.json() });
  } catch {
    return res.status(502).json({ feature: null });
  }
}

const PUBLISHED_FEATURE_URL = 'https://bmxstats-hub.vercel.app/api/featured-rider';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ feature: null });
  }
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const hasDatabase = Boolean(base && key);
  const usePublishedFeature = !hasDatabase && process.env.VERCEL_ENV === 'preview';
  if (!hasDatabase && !usePublishedFeature) return res.status(503).json({ feature: null });

  try {
    const signal = AbortSignal.timeout(8000);
    const response = usePublishedFeature
      ? await fetch(PUBLISHED_FEATURE_URL, { redirect: 'error', signal })
      : await fetch(`${base}/rest/v1/rpc/get_daily_ffc_feature`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: '{}',
        signal,
      });
    if (!response.ok) return res.status(502).json({ feature: null });
    const data = await response.json();
    return res.status(200).json({ feature: usePublishedFeature ? data?.feature ?? null : data });
  } catch {
    return res.status(502).json({ feature: null });
  }
}

export default async function handler(req, res) {
  const query = String(req.query?.q || '').trim();
  if (query.length < 2) return res.status(400).json({ message: 'Saisis au moins deux caractères.' });
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  if (!base || !key) return res.status(503).json({ message: 'Recherche en attente de la configuration Supabase.' });
  try {
    const response = await fetch(`${base}/rest/v1/rpc/search_riders`, {
      method: 'POST',
      headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ search_text: query }),
    });
    if (!response.ok) return res.status(502).json({ message: 'La recherche est momentanément indisponible.' });
    return res.status(200).json({ riders: await response.json() });
  } catch {
    return res.status(502).json({ message: 'La recherche est momentanément indisponible.' });
  }
}

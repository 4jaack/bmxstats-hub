export default async function handler(req, res) {
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  if (!base || !key) return res.status(503).json({ message: 'Base Supabase non configurée.' });
  const headers = { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' };

  try {
    const organization = String(req.query?.org || 'ffc');
    if (!['ffc', 'uci'].includes(organization)) return res.status(400).json({ message: 'Organisation invalide.' });
    const track = String(req.query?.track || '').trim();
    if (track) {
      const point = String(req.query?.point || 'start');
      if (!['start', 'full_lap'].includes(point)) return res.status(400).json({ message: 'Point de chronométrage invalide.' });
      const url = `${base}/rest/v1/rpc/get_track_rankings_by_org`;
      const rankings = [];
      const pageSize = 1000;
      for (let offset = 0; offset < 50000; offset += pageSize) {
        const response = await fetch(url, {
          method: 'POST',
          headers: { ...headers, Range: `${offset}-${offset + pageSize - 1}` },
          body: JSON.stringify({ requested_track: track, requested_point: point, requested_org: organization }),
        });
        if (!response.ok) return res.status(502).json({ message: 'Classement momentanément indisponible.' });
        const page = await response.json();
        rankings.push(...page);
        if (page.length < pageSize) break;
      }
      return res.status(200).json({ rankings });
    }

    const response = await fetch(`${base}/rest/v1/sessions?select=track_name&source=eq.sqorz&session_type=eq.competition&organization_code=eq.${organization}&track_name=not.is.null&order=track_name.asc&limit=1000`, { headers });
    if (!response.ok) return res.status(502).json({ message: 'Liste des pistes momentanément indisponible.' });
    const sessions = await response.json();
    const tracks = [...new Set(sessions.map((row) => row.track_name).filter((name) => name && !/chabeuil/i.test(name)))].sort((a, b) => a.localeCompare(b, 'fr'));
    return res.status(200).json({ tracks });
  } catch {
    return res.status(502).json({ message: 'Classement momentanément indisponible.' });
  }
}


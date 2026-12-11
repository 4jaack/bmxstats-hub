export default async function handler(req, res) {
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  if (!base || !key) return res.status(503).json({ message: 'Base Supabase non configurée.' });
  const headers = { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' };

  try {
    const organization = String(req.query?.org || 'ffc');
    if (!['ffc', 'uci', 'australia'].includes(organization)) return res.status(400).json({ message: 'Organisation invalide.' });
    const track = String(req.query?.track || '').trim();
    if (track) {
      const point = String(req.query?.point || 'start');
      if (!['start', 'first_straight', 'full_lap'].includes(point)) return res.status(400).json({ message: 'Point de chronométrage invalide.' });
      const url = `${base}/rest/v1/rpc/get_track_rankings_page_by_org`;
      const rankings = [];
      const pageSize = 1000;
      for (let offset = 0; offset < 50000; offset += pageSize) {
        const response = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify({ requested_track: track, requested_point: point, requested_org: organization, requested_offset: offset, requested_limit: pageSize }),
        });
        if (!response.ok) return res.status(502).json({ message: 'Classement momentanément indisponible.' });
        const page = await response.json();
        rankings.push(...page);
        if (page.length < pageSize) break;
      }
      return res.status(200).json({ rankings });
    }

    const isAustralia = organization === 'australia';
    const orgCodes = isAustralia ? ['australia', 'pinerivers'] : [organization];
    const source = isAustralia ? 'my.sqorz' : 'sqorz';
    const sessionType = isAustralia ? 'training' : 'competition';
    const responses = await Promise.all(orgCodes.map((code) =>
      fetch(`${base}/rest/v1/sessions?select=track_name&source=eq.${source}&session_type=eq.${sessionType}&organization_code=eq.${code}&track_name=not.is.null&order=track_name.asc&limit=1000`, { headers })
    ));
    if (responses.some((response) => !response.ok)) return res.status(502).json({ message: 'Liste des pistes momentanément indisponible.' });
    const sessions = (await Promise.all(responses.map((response) => response.json()))).flat();
    const tracks = [...new Set(sessions.map((row) => row.track_name).filter((name) => name && !/chabeuil/i.test(name)))].sort((a, b) => a.localeCompare(b, 'fr'));
    return res.status(200).json({ tracks });
  } catch {
    return res.status(502).json({ message: 'Classement momentanément indisponible.' });
  }
}


export default async function handler(req, res) {
  const id = String(req.query?.id || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).json({ message: 'Identifiant pilote invalide.' });
  const organization = organization;
  if (!['ffc', 'uci'].includes(organization)) return res.status(400).json({ message: 'Organisation invalide.' });
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  if (!base || !key) return res.status(503).json({ message: 'Base Supabase non configurée.' });
  const headers = { apikey: key, authorization: `Bearer ${key}` };
  try {
    const [riderResponse, resultsResponse, statsResponse] = await Promise.all([
      fetch(`${base}/rest/v1/rpc/get_public_rider_profile`, {
        method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ rider_uuid: id }),
      }),
      fetch(`${base}/rest/v1/timing_results?rider_id=eq.${id}&select=id,session_id,timing_point,time_ms,rider_class,category,start_grid,source_result_id,race_stage,phase_order,race_order,sessions!inner(title,track_name,session_date,session_type,organization_code,source_url,tracks(name))&sessions.organization_code=eq.${String(req.query?.org || 'ffc')}&order=sessions(session_date).desc`, { headers }),
      fetch(`${base}/rest/v1/rpc/get_public_rider_stats_by_org`, {
        method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ rider_uuid: id, requested_org: String(req.query?.org || 'ffc') }),
      }),
    ]);
    if (!riderResponse.ok || !resultsResponse.ok || !statsResponse.ok) return res.status(502).json({ message: 'Lecture du profil impossible.' });
    const [riders, results, statsRows] = await Promise.all([riderResponse.json(), resultsResponse.json(), statsResponse.json()]);
    if (!riders.length) return res.status(404).json({ message: 'Pilote introuvable.' });
    return res.status(200).json({ rider: riders[0], results, stats: statsRows[0] || {} });
  } catch {
    return res.status(502).json({ message: 'Lecture du profil impossible.' });
  }
}


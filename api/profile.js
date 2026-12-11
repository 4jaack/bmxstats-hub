import { isPineRiversTrack } from '../lib/my-sqorz.js';

const NOLAN_PARK_MINIMUM_MS = { start: 1700, first_straight: 7500, full_lap: 33000 };

export default async function handler(req, res) {
  const id = String(req.query?.id || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).json({ message: 'Identifiant pilote invalide.' });
  const organization = String(req.query?.org || 'ffc');
  if (!['ffc', 'uci', 'pinerivers', 'usabmx'].includes(organization)) return res.status(400).json({ message: 'Organisation invalide.' });
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  if (!base || !key) return res.status(503).json({ message: 'Base Supabase non configurée.' });
  const headers = { apikey: key, authorization: `Bearer ${key}` };
  try {
    const riderResponse = await fetch(`${base}/rest/v1/rpc/get_public_rider_profile`, {
      method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ rider_uuid: id }),
    });
    if (!riderResponse.ok) return res.status(502).json({ message: 'Lecture du profil impossible.' });
    const riders = await riderResponse.json();
    if (!riders.length) return res.status(404).json({ message: 'Pilote introuvable.' });
    if (organization === 'pinerivers' && process.env.SUPABASE_SERVICE_ROLE_KEY) {
      try {
        await importPineRiversTraining(base, process.env.SUPABASE_SERVICE_ROLE_KEY, id, riders[0].transponders || []);
      } catch (error) {
        console.error('Pine Rivers training sync failed:', error?.message || 'Unknown error');
      }
    }
    const resultsUrl = `${base}/rest/v1/timing_results?rider_id=eq.${id}&select=id,session_id,timing_point,time_ms,club,rider_class,category,start_grid,source_result_id,race_stage,phase_order,race_order,sessions!inner(title,track_name,session_date,session_type,organization_code,source_url,tracks(name))&sessions.organization_code=eq.${organization}&order=sessions(session_date).desc`;
    const [results, clubsResponse, statsRows] = await Promise.all([
      fetchProfileResults(resultsUrl, headers, organization === 'pinerivers'),
      fetch(`${base}/rest/v1/timing_results?rider_id=eq.${id}&club=not.is.null&select=club,sessions!inner(session_date,organization_code)&order=sessions(session_date).desc&limit=10000`, { headers }),
      organization === 'pinerivers'
        ? Promise.resolve([])
        : fetch(`${base}/rest/v1/rpc/get_public_rider_stats_by_org`, {
            method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ rider_uuid: id, requested_org: organization }),
          }).then(async (response) => response.ok ? response.json() : null),
    ]);
    if (results === null || !clubsResponse.ok || statsRows === null) return res.status(502).json({ message: 'Lecture du profil impossible.' });
    const clubRows = await clubsResponse.json();
    const clubs = [];
    for (const row of clubRows) {
      const club = String(row.club || '').trim();
      if (club && !clubs.some((name) => name.toLocaleLowerCase() === club.toLocaleLowerCase())) clubs.push(club);
    }
    const currentClub = String(riders[0].club || '').trim();
    if (currentClub && !clubs.some((name) => name.toLocaleLowerCase() === currentClub.toLocaleLowerCase())) clubs.push(currentClub);
    riders[0].clubs = clubs;
    const visibleResults = organization === 'pinerivers'
      ? results.filter((row) => row.sessions?.track_name !== 'Nolan Park'
        || row.time_ms >= (NOLAN_PARK_MINIMUM_MS[row.timing_point] ?? 0))
      : results;
    return res.status(200).json({ rider: riders[0], results: visibleResults, stats: statsRows[0] || {} });
  } catch {
    return res.status(502).json({ message: 'Lecture du profil impossible.' });
  }
}



async function fetchProfileResults(url, headers, paginate) {
  if (!paginate) {
    const response = await fetch(url, { headers });
    return response.ok ? response.json() : null;
  }
  const rows = [];
  const pageSize = 1000;
  while (true) {
    const response = await fetch(`${url},id.asc&limit=${pageSize}&offset=${rows.length}`, { headers });
    if (!response.ok) return null;
    const page = await response.json();
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

const MY_SQORZ = 'https://my.sqorz.com';

async function importPineRiversTraining(base, serviceKey, riderId, transponders) {
  const numbers = [...new Set((transponders || []).map((value) => String(value).trim()).filter(Boolean))];
  if (!numbers.length) return;
  const headers = { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, 'content-type': 'application/json' };
  const db = async (path, options = {}) => {
    const response = await fetch(`${base}/rest/v1/${path}`, { ...options, headers: { ...headers, ...options.headers } });
    if (!response.ok) throw new Error(`Supabase request failed (${response.status})`);
    return response.status === 204 ? [] : response.json();
  };
  const upsert = (table, rows, conflict) => db(`${table}?on_conflict=${encodeURIComponent(conflict)}`, {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify(rows),
  });
  const feeds = await Promise.all(numbers.map(async (number) => {
    try {
      const response = await fetch(`${MY_SQORZ}/json/training/transponder/${encodeURIComponent(number)}`, { headers: { accept: 'application/json' } });
      if (!response.ok) return { number, events: [] };
      const data = await response.json();
      return { number, events: data.eventTrainingDetails || [] };
    } catch {
      return { number, events: [] };
    }
  }));
  console.info('Pine Rivers My Sqorz lookup:', { transponders: numbers.length, returnedEvents: feeds.reduce((count, feed) => count + feed.events.length, 0) });
  for (const feed of feeds) {
    for (const event of feed.events) {
      const detail = event.trainingDetail;
      if (!detail?.eventId) continue;
      const member = (detail.members || []).find((item) => String(item.transponder || '').toUpperCase() === feed.number.toUpperCase());
      if (!member?.trainingLaps?.length) continue;
      const tracks = (detail.tracks || []).filter((track) => isPineRiversTrack(event, track));
      for (const track of tracks) {
        const trackName = String(track.trackName || 'Nolan Park').trim();
        const trackRows = await upsert('tracks', [{ name: trackName, source_org_code: 'pinerivers' }], 'name,source_org_code');
        const sessionKey = `${detail.eventId}:${track.trackId}`;
        const sessionRows = await upsert('sessions', [{
          session_type: 'training',
          organization_code: 'pinerivers',
          title: detail.eventName || 'Entraînement Sqorz',
          track_name: trackName,
          track_id: trackRows[0]?.id || null,
          session_date: detail.eventDate || null,
          source: 'my.sqorz',
          source_event_id: sessionKey,
          source_url: `${MY_SQORZ}/training/transponder/${encodeURIComponent(feed.number)}`,
        }], 'source,source_event_id');
        const sessionId = sessionRows[0]?.id;
        if (!sessionId) continue;
        const loopNames = (track.trackLoops || []).map((item) => String(item.loopName || '').toLowerCase());
        const firstStraightIndex = loopNames.findIndex((name) => /^(c1e|c1|corner1|1ere|premiere)/.test(name));
        const classInfo = (detail.classes || []).find((item) => item.classCode === member.classCode);
        const results = [];
        for (const lap of member.trainingLaps) {
          if (lap.trackId !== track.trackId || !Array.isArray(lap.lapTimes)) continue;
          lap.lapTimes.forEach((value, index) => {
            const timeMs = Number(value);
            if (!Number.isFinite(timeMs) || timeMs <= 0 || timeMs > 180000) return;
            const loopName = loopNames[index] || '';
            const point = /hill|start|gate|depart/.test(loopName) ? 'start'
              : index === firstStraightIndex ? 'first_straight'
              : /finish|arriv/.test(loopName) ? 'full_lap' : null;
            if (!point) return;
            results.push({
              session_id: sessionId,
              rider_id: riderId,
              timing_point: point,
              time_ms: Math.round(timeMs),
              rider_class: classInfo?.className || member.classCode || 'Entraînement',
              category: classInfo?.classType || null,
              source_result_id: `${lap.lapId || lap.startNumber || 'lap'}:${track.trackId}:${index}`,
              race_stage: null,
              phase_order: 0,
              race_order: Number(lap.startNumber) || null,
            });
          });
        }
        if (results.length) await upsert('timing_results', results, 'session_id,rider_id,timing_point,source_result_id');
      }
    }
  }
}

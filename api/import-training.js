import { isPineRiversTrack } from '../lib/my-sqorz.js';

const MY_SQORZ = 'https://my.sqorz.com';
const BATCH_SIZE = 60;
const CONCURRENCY = 10;

export default async function handler(req, res) {
  if (req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}` || !process.env.CRON_SECRET) {
    return res.status(401).json({ message: 'Unauthorized' });
  }
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) return res.status(503).json({ message: 'Supabase import credentials are not configured.' });
  const headers = { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' };
  const db = async (path, options = {}) => {
    const response = await fetch(`${base}/rest/v1/${path}`, { ...options, headers: { ...headers, ...options.headers } });
    if (!response.ok) throw new Error(`Supabase request failed (${response.status}): ${await response.text()}`);
    return response.status === 204 ? [] : response.json();
  };
  const upsert = async (table, rows, conflict) => {
    if (!rows.length) return [];
    return db(`${table}?on_conflict=${encodeURIComponent(conflict)}`, {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify(rows),
    });
  };
  try {
    const cursorRows = await db('training_import_cursor?select=last_transponder&singleton=eq.true&limit=1');
    const cursor = cursorRows[0]?.last_transponder;
    const readBatch = (after) => {
      const query = new URLSearchParams({
        select: 'transponder_number,rider_id',
        order: 'transponder_number.asc,rider_id.asc',
        transponder_number: 'match.^[A-Z]{2}-[0-9]{5}$',
        limit: String(BATCH_SIZE + 1),
      });
      if (after) query.append('transponder_number', 'gt.' + after);
      return db('rider_transponders?' + query);
    };
    let remaining = await readBatch(cursor);
    if (cursor && !remaining.length) remaining = await readBatch();
    const rows = remaining.slice(0, BATCH_SIZE);
    const batch = [...new Map(rows.map(row => [row.transponder_number, row])).values()];
    let importedEvents = 0, importedResults = 0, checkedTransponders = 0;
    for (let offset = 0; offset < batch.length; offset += CONCURRENCY) {
      const group = batch.slice(offset, offset + CONCURRENCY);
      const feeds = await Promise.all(group.map(async row => {
        const response = await fetch(`${MY_SQORZ}/json/training/transponder/${encodeURIComponent(row.transponder_number)}`, { headers: { accept: 'application/json' } });
        if (!response.ok) return { row, events: [] };
        const data = await response.json();
        return { row, events: data.eventTrainingDetails || [] };
      }));
      for (const feed of feeds) {
        checkedTransponders++;
        for (const event of feed.events) {
          const detail = event.trainingDetail;
          const member = (detail?.members || []).find(x => String(x.transponder || '').toUpperCase() === feed.row.transponder_number.toUpperCase());
          if (!member?.trainingLaps?.length) continue;
          for (const track of detail.tracks || []) {
            const laps = member.trainingLaps.filter(lap => lap.trackId === track.trackId && Array.isArray(lap.lapTimes));
            if (!laps.length) continue;
            const pineRivers = isPineRiversTrack(event, track);
            const trackName = String(track.trackName || (pineRivers ? 'Nolan Park' : event.accountName || 'Piste inconnue')).trim();
            const trackRows = await upsert('tracks', [{ name: trackName, source_org_code: pineRivers ? 'pinerivers' : 'my.sqorz' }], 'name,source_org_code');
            const sessionKey = `${detail.eventId}:${track.trackId}`;
            const savedSessions = await upsert('sessions', [{
              session_type: 'training',
              ...(pineRivers && { organization_code: 'pinerivers' }),
              title: detail.eventName || 'Entraînement Sqorz', track_name: trackName,
              track_id: trackRows[0]?.id || null, session_date: detail.eventDate || null,
              source: 'my.sqorz', source_event_id: sessionKey, source_url: `${MY_SQORZ}/training/transponder/${encodeURIComponent(feed.row.transponder_number)}`,
            }], 'source,source_event_id');
            const sessionId = savedSessions[0]?.id;
            if (!sessionId) continue;
            const loopNames = (track.trackLoops || []).map(x => String(x.loopName || '').toLowerCase());
            const firstStraightIndex = loopNames.findIndex(name => /^(c1e|c1|corner1|1ere|premiere)/.test(name));
            const classInfo = (detail.classes || []).find(x => x.classCode === member.classCode);
            const results = [];
            for (const lap of laps) {
              const lapId = pineRivers ? lap.lapId || lap.startNumber || 'lap' : lap.lapId;
              lap.lapTimes.forEach((value, index) => {
                const timeMs = Number(value);
                if (!Number.isFinite(timeMs) || timeMs <= 0 || timeMs > 180000) return;
                const loopName = loopNames[index] || '';
                const point = /hill|start|gate|depart/.test(loopName) ? 'start'
                  : (pineRivers ? index === firstStraightIndex : /^(c1|corner1|1ere|premiere)/.test(loopName)) ? 'first_straight'
                  : /finish|arriv/.test(loopName) ? 'full_lap' : null;
                if (!point) return;
                results.push({
                  session_id: sessionId, rider_id: feed.row.rider_id, timing_point: point, time_ms: Math.round(timeMs),
                  rider_class: classInfo?.className || member.classCode || 'Entraînement',
                  category: classInfo?.classType || null, source_result_id: `${lapId}:${track.trackId}:${index}`,
                  race_stage: null, phase_order: 0, race_order: Number(lap.startNumber) || null,
                });
              });
            }
            const saved = await upsert('timing_results', results, 'session_id,rider_id,timing_point,source_result_id');
            if (saved.length) { importedEvents++; importedResults += saved.length; }
          }
        }
      }
    }
    const last = batch.at(-1)?.transponder_number || null;
    const finished = remaining.length <= BATCH_SIZE;
    await upsert('training_import_cursor', [{ singleton: true, last_transponder: finished ? null : last, updated_at: new Date().toISOString() }], 'singleton');
    return res.status(200).json({ checkedTransponders, importedEvents, timingResults: importedResults, nextTransponder: finished ? null : last });
  } catch (error) {
    console.error('My Sqorz training import failed:', error);
    return res.status(502).json({ message: 'My Sqorz training import failed. Check server logs.' });
  }
}

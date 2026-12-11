// Keep UCI imports scoped to Challenge championship events.
const SQORZ = 'https://our.sqorz.com';
const BATCH_SIZE = 400;

export default async function handler(req, res) {
  const cronAuthorized = Boolean(process.env.CRON_SECRET) && req.headers.authorization === `Bearer ${process.env.CRON_SECRET}`;
  const historyAuthorized = Boolean(process.env.FFC_HISTORY_IMPORT_TOKEN) && req.query?.history_token === process.env.FFC_HISTORY_IMPORT_TOKEN;
  if (!cronAuthorized && !historyAuthorized) return res.status(401).json({ message: 'Unauthorized' });
  const historyBatch = Number.parseInt(String(req.query?.history_batch ?? ''), 10);
  const historyMode = historyAuthorized && Number.isInteger(historyBatch) && historyBatch >= 0;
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
    const output = [];
    for (let i = 0; i < rows.length; i += BATCH_SIZE) {
      const batch = rows.slice(i, i + BATCH_SIZE);
      if (!batch.length) continue;
      output.push(...await db(`${table}?on_conflict=${encodeURIComponent(conflict)}`, {
        method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify(batch),
      }));
    }
    return output;
  };
  try {
    const [orgResponse, uciResponse, known] = await Promise.all([
      fetch(`${SQORZ}/json/org/ffc`, { headers: { accept: 'application/json' } }),
      fetch(`${SQORZ}/json/org/ucibmxworlds`, { headers: { accept: 'application/json' } }),
      db('sessions?select=source_event_id&source=eq.sqorz&source_event_id=not.is.null&limit=10000'),
    ]);
    if (!orgResponse.ok) throw new Error('Sqorz FFC account is unavailable.');
    if (!uciResponse.ok) throw new Error('Sqorz UCI account is unavailable.');
    const org = await orgResponse.json();
    const uciOrg = await uciResponse.json();
    const knownIds = new Set(known.map((s) => s.source_event_id));
    const events = (org.events || []).filter((e) => e.publish && e.eventType === 'race' && e.sportType === 'bmx' && e.eventId)
      .sort((a, b) => b.eventDate.localeCompare(a.eventDate));
    // Revisit recent events for late result changes, then work backward through history in small chunks.
    const recent = events.slice(0, 5);
    const backfill = events.slice(5).filter((e) => !knownIds.has(e.eventId)).slice(0, 8);
    const openNormandie = events.find((e) => /OPEN DE NORMANDIE 2026/i.test(e.eventName || '')) || { eventId: '6996ddc7671918eed59b2985', eventName: 'OPEN DE NORMANDIE 2026', eventDate: '2026-02-28' };
    const allHistoryEvents = [...new Map([...events, openNormandie].map((e) => [e.eventId, e])).values()]
      .sort((a, b) => b.eventDate.localeCompare(a.eventDate));
    const selectedFfc = historyMode
      ? allHistoryEvents.slice(historyBatch * 8, (historyBatch + 1) * 8).map((e) => ({ ...e, orgCode: 'ffc' }))
      : [...new Map([...recent, ...backfill, openNormandie].map((e) => [e.eventId, { ...e, orgCode: 'ffc' }])).values()];
    const uciWindows = [['2024-05-12','2024-05-15'], ['2025-07-28','2025-07-31'], ['2026-07-22','2026-07-25']];
    const uciCandidates = (uciOrg.events || []).filter((e) => e.publish && e.eventType === 'race' && e.sportType === 'bmx' &&
      uciWindows.some(([from,to]) => e.eventDate >= from && e.eventDate <= to) && !knownIds.has(e.eventId))
      .sort((a,b) => b.eventDate.localeCompare(a.eventDate));
    const selectedUci = uciCandidates.slice(0,4).map((e) => ({ ...e, orgCode: 'uci' }));
    const selected = historyMode ? selectedFfc : [...selectedFfc, ...selectedUci];
    let importedEvents = 0, riderCount = 0, resultCount = 0;
    for (const summary of selected) {
      const orgCode = summary.orgCode || 'ffc';
      const response = await fetch(`${SQORZ}/json/event/${summary.eventId}`, { headers: { accept: 'application/json' } });
      if (!response.ok) continue;
      const event = await response.json();
      const detailByPerson = new Map();
      for (const klass of event.classRanks || []) {
        for (const rider of klass.competitorRankSummaries || []) {
          if (!rider.memberId) continue;
          const details = Array.isArray(rider.competitorRankDetails) ? rider.competitorRankDetails : [];
          const times = details.filter((d) => secondsToMs(d.time) || secondsToMs(d.hillTime));
          if (!times.length) continue;
          const current = detailByPerson.get(String(rider.memberId)) || { rider, className: klass.className, category: klass.classCategory, times: [] };
          current.times.push(...times.map((d) => ({ ...d, className: klass.className, category: klass.classCategory })));
          detailByPerson.set(String(rider.memberId), current);
        }
      }
      const competitors = [...detailByPerson.values()];
      const existingRidersByMemberId = new Map();
      const memberIds = [...new Set(competitors.map(({ rider }) => String(rider.memberId)))];
      for (let i = 0; i < memberIds.length; i += 150) {
        const batch = memberIds.slice(i, i + 150);
        const sourceIds = orgCode === 'uci' ? batch : batch.map((id) => `uci:${id}`);
        const found = await db(`riders?select=id,source_person_id,first_name,last_name,club&source_person_id=in.(${sourceIds.join(',')})&limit=200`);
        for (const existing of found) {
          const memberId = orgCode === 'uci' ? String(existing.source_person_id) : String(existing.source_person_id).replace(/^uci:/, '');
          existingRidersByMemberId.set(memberId, existing);
        }
      }
      const riderSourceIds = new Map();
      const riderRows = competitors.map(({ rider }) => {
        const memberId = String(rider.memberId);
        const existing = existingRidersByMemberId.get(memberId);
        const sourceId = existing?.source_person_id || (orgCode === 'uci' ? `uci:${memberId}` : memberId);
        riderSourceIds.set(memberId, sourceId);
        return {
          source_person_id: sourceId,
          first_name: orgCode === 'ffc' ? (rider.firstName || existing?.first_name || '') : (existing?.first_name || rider.firstName || ''),
          last_name: orgCode === 'ffc' ? (rider.lastName || existing?.last_name || '') : (existing?.last_name || rider.lastName || ''),
          club: existing?.club || (orgCode === 'ffc' ? rider.groupName || null : null),
        };
      });
      const savedRiders = await upsert('riders', riderRows, 'source_person_id');
      const riderIds = new Map(savedRiders.map((r) => [String(r.source_person_id), r.id]));
      const transponders = new Map();
      for (const { rider } of competitors) {
        const sourceId = riderSourceIds.get(String(rider.memberId));
        if (rider.transponder && riderIds.has(sourceId)) {
          const row = { transponder_number: String(rider.transponder).trim(), rider_id: riderIds.get(sourceId) };
          transponders.set(`${row.transponder_number}:${row.rider_id}`, row);
        }
      }
      await upsert('rider_transponders', [...transponders.values()], 'transponder_number,rider_id');
      const title = orgCode === 'uci'
        ? `UCI BMX World Challenge ${String(summary.eventDate).slice(0,4)} · ${({ '2024': 'Rock Hill', '2025': 'Copenhagen', '2026': 'Brisbane' })[String(summary.eventDate).slice(0,4)] || 'UCI'}`
        : (event.eventSummary?.eventName || summary.eventName || 'Compétition FFC');
      const suffix = /\s[-–]\s(.+)$/.exec(title)?.[1]?.trim() || null;
      const summaryTrack = event.eventSummary?.trackName || event.eventSummary?.location || event.eventSummary?.venue || null;
      const titleUpper = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
      const knownTrack = [
        ['SAINT-QUENTIN-EN-YVELINES', /SAINT[- ]?QUENTIN|\bSQY\b|YVELINES/],
        ['SAINT-ÉTIENNE', /SAINT[- ]?ETIENNE|ST[- ]?ETIENNE/],
        ['CHÂLETTE-SUR-LOING', /CHALETTE/], ['LA CHAPELLE', /LA CHAPELLE/], ['AVENSAN', /AVENSAN/], ['DESCARTES', /DESCARTES/],
        ['BESANÇON', /BESANCON/], ['COMPIÈGNE', /COMPIEGNE/], ['TRÉGUEUX', /TREGUEUX/],
        ['GUIPAVAS', /GUIPAVAS/], ['LIMOGES', /LIMOGES/], ['COURNON', /COURNON/],
        ['CHARTRES', /CHARTRES/], ['LEMPDES', /LEMPDES/], ['MACHECOUL', /MACHECOUL/],
        ['TROYES', /TROYES/], ['AVIGNON', /AVIGNON/], ['SARRIANS', /SARRIANS/],
        ['MOURS', /MOURS/], ['CAEN', /CAEN|NORMANDIE/], ['TOURS', /TOURS/]
      ].find(([, pattern]) => pattern.test(titleUpper))?.[0] || null;
      const rawTrackName = orgCode === 'uci'
        ? ({ '2024': 'ROCK HILL', '2025': 'COPENHAGEN', '2026': 'BRISBANE' })[String(summary.eventDate).slice(0,4)]
        : summaryTrack || knownTrack || (/OPEN DE NORMANDIE 2026/i.test(title) ? 'CAEN' : /CHAMPIONNATS DE FRANCE 2026/i.test(title) ? 'BESANÇON' : suffix);
      const trackName = /LA CHAPELLE(?:\s+(?:ST\.?\s+)?MESMIN)?/i.test(String(rawTrackName || '')) ? 'LA CHAPELLE' : rawTrackName;
      const tracks = trackName ? await upsert('tracks', [{ name: trackName, source_org_code: orgCode }], 'name,source_org_code') : [];
      const sessionRows = await upsert('sessions', [{
        session_type: 'competition', organization_code: orgCode, title, track_name: trackName, track_id: tracks[0]?.id || null, session_date: event.eventSummary?.eventDate || summary.eventDate,
        source: 'sqorz', source_event_id: summary.eventId,
        source_url: `${SQORZ}/org/${orgCode === 'uci' ? 'ucibmxworlds' : 'ffc'}/event/${summary.eventId}`,
      }], 'source,source_event_id');
      const sessionId = sessionRows[0]?.id;
      if (!sessionId) continue;
      const results = new Map();
      for (const { rider, times } of competitors) {
        const riderId = riderIds.get(riderSourceIds.get(String(rider.memberId)));
        if (!riderId) continue;
        for (const detail of times) {
          const phase = [detail.phaseBlockCode, detail.phaseCode, detail.raceName].filter(Boolean).join(':');
          const stage = raceStage(detail, orgCode);
          for (const [sourceKey, raw, point] of [['hill', detail.hillTime, 'start'], ['lap', detail.time, 'full_lap']]) {
            const timeMs = secondsToMs(raw);
            if (!timeMs || (point === 'start' && timeMs < 500)) continue;
            const sourceResultId = `${summary.eventId}:${orgCode === 'uci' ? `${detail.className || ''}:` : ''}${rider.memberId}:${phase}:${sourceKey}`;
            results.set(sourceResultId, {
              session_id: sessionId, rider_id: riderId, timing_point: point, time_ms: timeMs,
              club: orgCode === 'ffc' ? (rider.groupName || null) : (existingRidersByMemberId.get(String(rider.memberId))?.club || null),
              rider_class: detail.className || null, category: normalizedCategory(detail.className, detail.category),
              race_stage: stage.label, phase_order: stage.order, race_order: stage.raceOrder,
              source_result_id: sourceResultId,
            });
          }
        }
      }
      const savedResults = await upsert('timing_results', [...results.values()], 'session_id,rider_id,timing_point,source_result_id');
      importedEvents++;
      riderCount += riderRows.length;
      resultCount += savedResults.length;
    }
    return res.status(200).json({ importedEvents, ridersSeen: riderCount, timingResults: resultCount, backfillRemaining: historyMode ? Math.max(0, allHistoryEvents.length - (historyBatch + 1) * 8) : Math.max(0, events.length - knownIds.size - backfill.length), uciBackfillRemaining: Math.max(0, uciWindows.reduce((sum,[from,to]) => sum + (uciOrg.events || []).filter(e => e.eventDate >= from && e.eventDate <= to && e.publish && e.eventType === 'race' && e.sportType === 'bmx' && !knownIds.has(e.eventId)).length,0) - selectedUci.length) });
  } catch (error) {
    console.error('Sqorz FFC/UCI import failed:', error);
    return res.status(502).json({ message: 'Sqorz import failed. Check server logs.' });
  }
}

function raceStage(detail, orgCode = 'ffc') {
  const code = String(detail.phaseCode || detail.phaseBlockCode || '').trim().toUpperCase();
  let label = '—', order = 80;
  let match = /[MR]([1-3])$/.exec(code);
  if (match) { label = code.startsWith('M') ? `M${match[1]}` : `R${match[1]}`; order = 10 + Number(match[1]); }
  else if (/32F$/.test(code)) { label = '32F'; order = 20; }
  else if (/16F$/.test(code)) { label = '16F'; order = 30; }
  else if (/8F$/.test(code)) { label = '8F'; order = 40; }
  else if (/4F$/.test(code)) { label = '4F'; order = 50; }
  else if (/2F$/.test(code)) { label = '2F'; order = 60; }
  else if (/1F$/.test(code)) { label = '1F'; order = 70; }
  else if (/LCQ/.test(code)) { label = 'LCQ'; order = 19; }
  else if (/^TT/.test(code)) { label = 'TT'; order = 1; }
  const raceOrder = Number(/([0-9]+)$/.exec(String(detail.raceName || ''))?.[1] || 0) || null;
  return { label, order, raceOrder };
}

function secondsToMs(value) {
  const parsed = Number.parseFloat(String(value ?? '').replace(',', '.'));
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 1000) : null;
}


function normalizedCategory(className, category) {
  if (/^(?:fille|garçon|garcon)\s+(?:15|16)\s+championnat$/i.test(String(className || '').trim())) return 'u17';
  return category || null;
}

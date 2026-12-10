const SQORZ = 'https://our.sqorz.com';

export default async function handler(req, res) {
  const id = String(req.query?.id || '').trim();
  if (!/^[a-zA-Z0-9_-]{12,64}$/.test(id)) return res.status(400).json({ message: 'Identifiant d’événement invalide.' });
  try {
    const response = await fetch(`${SQORZ}/json/event/${encodeURIComponent(id)}`, {
      headers: { accept: 'application/json' },
      next: { revalidate: 300 },
    });
    if (!response.ok) return res.status(502).json({ message: 'Résultats Sqorz momentanément indisponibles.' });
    const source = await response.json();
    const summary = source.eventSummary || {};
    const classes = (source.classRanks || []).map((klass) => {
      const entries = (klass.competitorRankSummaries || []).map((rider, index) => {
        const details = Array.isArray(rider.competitorRankDetails) ? rider.competitorRankDetails : [];
        const rankValue = rider.rank ?? rider.position ?? rider.place ?? rider.overallRank;
        const parsedRank = Number(rankValue);
        return {
          rank: Number.isFinite(parsedRank) && parsedRank > 0 ? parsedRank : index + 1,
          name: [rider.firstName, rider.lastName].filter(Boolean).join(' ').trim() || 'Pilote',
          club: rider.groupName || null,
          startMs: bestStartTime(details.map((item) => item.hillTime)),
          lapMs: bestTime(details.map((item) => item.time)),
        };
      }).sort((a, b) => a.rank - b.rank);
      return {
        name: klass.className || klass.classCategory || 'Catégorie',
        count: entries.length,
        riders: entries.slice(0, 10),
      };
    }).filter((klass) => klass.count > 0)
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=3600');
    return res.status(200).json({
      event: {
        name: summary.eventName || source.eventName || 'Événement FFC',
        date: summary.eventDate || source.eventDate || null,
        endDate: summary.eventEndDate || source.eventEndDate || null,
        type: summary.eventType || source.eventType || 'Compétition',
        status: summary.status || source.status || null,
        classes,
      },
    });
  } catch {
    return res.status(502).json({ message: 'Résultats Sqorz momentanément indisponibles.' });
  }
}

function bestStartTime(values) {
  const valid = values.filter((value) => Number.parseFloat(String(value ?? '').replace(',', '.')) >= 0.5);
  return bestTime(valid);
}

function bestTime(values) {
  const parsed = values.map((value) => Number.parseFloat(String(value ?? '').replace(',', '.')))
    .filter((value) => Number.isFinite(value) && value > 0);
  return parsed.length ? Math.round(Math.min(...parsed) * 1000) : null;
}


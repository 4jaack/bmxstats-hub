export default async function handler(req, res) {
  try {
    const response = await fetch('https://our.sqorz.com/json/org/ffc', {
      headers: { accept: 'application/json' },
      next: { revalidate: 300 },
    });
    if (!response.ok) return res.status(502).json({ message: 'Sqorz ne répond pas.', events: [] });
    const account = await response.json();
    const events = (account.events || [])
      .filter((event) => event.publish && event.eventDate && !/chabeuil/i.test(event.eventName || ''))
      .map(({ eventId, eventName, eventDate, eventEndDate, eventType, sportType, entered, status }) => ({
        eventId, eventName, eventDate, eventEndDate, eventType, sportType, entered, status,
      }))
      .sort((a, b) => b.eventDate.localeCompare(a.eventDate));
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=3600');
    return res.status(200).json({ account: account.accountName, events });
  } catch {
    return res.status(502).json({ message: 'Source Sqorz momentanément indisponible.', events: [] });
  }
}


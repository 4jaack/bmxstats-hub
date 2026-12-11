import { ACCESS_COOKIE, REFRESH_COOKIE, expiredSessionCookies, isSameOriginJson,
  readCookie, requestAuth, sessionCookies } from '../lib/account-session.js';

const RIDER_ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const ORGANIZATIONS = ['ffc', 'uci', 'pinerivers', 'usabmx'];

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Vary', 'Cookie');
  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ message: 'Méthode non autorisée.' });
  }

  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  if (!base || !key) return res.status(503).json({ message: 'Les favoris sont momentanément indisponibles.' });

  let path = 'rpc/list_my_rider_favorites';
  let options = { method: 'POST', body: '{}' };
  if (req.method === 'POST') {
    if (!isSameOriginJson(req)) return res.status(403).json({ message: 'Requête non autorisée.' });
    const { action, riderId, organization } = req.body || {};
    if (typeof riderId !== 'string' || !RIDER_ID.test(riderId) || !['add', 'remove'].includes(action)) {
      return res.status(400).json({ message: 'Favori invalide.' });
    }
    if (action === 'add') {
      if (!ORGANIZATIONS.includes(organization)) return res.status(400).json({ message: 'Organisation invalide.' });
      path = 'rider_favorites?on_conflict=user_id,rider_id';
      options = {
        method: 'POST',
        headers: { Prefer: 'resolution=ignore-duplicates,return=minimal,missing=default' },
        body: JSON.stringify({ rider_id: riderId, organization_code: organization }),
      };
    } else {
      path = 'rider_favorites?rider_id=eq.' + riderId;
      options = { method: 'DELETE', headers: { Prefer: 'return=minimal' } };
    }
  }

  const accessToken = readCookie(req, ACCESS_COOKIE);
  const refreshToken = readCookie(req, REFRESH_COOKIE);
  const store = (token) => fetch(`${base}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: key,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
    signal: AbortSignal.timeout(10000),
  });

  try {
    let response = accessToken ? await store(accessToken) : null;
    if ((!response || response.status === 401) && refreshToken) {
      const { response: refreshed, data } = await requestAuth(base, key, 'token?grant_type=refresh_token', { refresh_token: refreshToken });
      if (refreshed.ok && data?.access_token && data.refresh_token) {
        res.setHeader('Set-Cookie', sessionCookies(data));
        response = await store(data.access_token);
      } else if (refreshed.status === 429 || refreshed.status >= 500) {
        return res.status(503).json({ message: 'Les favoris sont momentanément indisponibles.' });
      }
    }

    if (!response || response.status === 401) {
      if (accessToken || refreshToken) res.setHeader('Set-Cookie', expiredSessionCookies());
      return res.status(401).json({ message: 'Connecte-toi pour accéder à tes favoris.' });
    }
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      if (error?.message === 'favorites_limit_reached') {
        return res.status(409).json({ message: 'Tu as déjà 10 pilotes favoris. Retire-en un pour ajouter ce pilote.' });
      }
      if (error?.code === '23503') return res.status(404).json({ message: 'Pilote introuvable.' });
      return res.status(502).json({ message: 'Impossible de charger ou modifier tes favoris.' });
    }

    if (req.method === 'GET') return res.status(200).json({ favorites: await response.json() });
    return res.status(200).json({ ok: true });
  } catch {
    return res.status(503).json({ message: 'Les favoris sont momentanément indisponibles.' });
  }
}

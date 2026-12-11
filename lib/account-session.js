export const ACCESS_COOKIE = '__Host-bmx-account';
export const REFRESH_COOKIE = '__Host-bmx-refresh';
const SESSION_SECONDS = 7 * 24 * 60 * 60;

function cookie(name, value, maxAge) {
  return `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

export function readCookie(req, name) {
  const entry = req.headers.cookie?.split('; ').find((part) => part.startsWith(name + '='));
  try {
    return entry ? decodeURIComponent(entry.slice(name.length + 1)) : '';
  } catch {
    return '';
  }
}

export function sessionCookies(session) {
  return [
    cookie(ACCESS_COOKIE, session.access_token, Math.max(1, Math.floor(session.expires_in || 3600))),
    cookie(REFRESH_COOKIE, session.refresh_token, SESSION_SECONDS),
  ];
}

export function expiredSessionCookies() {
  return [cookie(ACCESS_COOKIE, '', 0), cookie(REFRESH_COOKIE, '', 0)];
}

export function isSameOriginJson(req) {
  return req.headers.origin === `https://${req.headers.host}`
    && /^application\/json(?:;|$)/i.test(req.headers['content-type'] || '');
}

export async function requestAuth(base, key, path, body, accessToken) {
  const response = await fetch(`${base}/auth/v1/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${accessToken || key}`,
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json().catch(() => null);
  return { response, data };
}

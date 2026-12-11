import { createHash, randomBytes } from 'node:crypto';

const ACCESS_COOKIE = '__Host-bmx-account';
const REFRESH_COOKIE = '__Host-bmx-refresh';
const CONFIRM_COOKIE = '__Host-bmx-confirm';
const CONFIRM_URL = 'https://bmxstats-hub.vercel.app/compte.html';
const SESSION_SECONDS = 7 * 24 * 60 * 60;

function cookie(name, value, maxAge) {
  return `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

function readCookie(req, name) {
  const entry = req.headers.cookie?.split('; ').find((part) => part.startsWith(name + '='));
  try {
    return entry ? decodeURIComponent(entry.slice(name.length + 1)) : '';
  } catch {
    return '';
  }
}

function sessionCookies(session) {
  return [
    cookie(ACCESS_COOKIE, session.access_token, Math.max(1, Math.floor(session.expires_in || 3600))),
    cookie(REFRESH_COOKIE, session.refresh_token, SESSION_SECONDS),
  ];
}

function account(user) {
  return {
    firstName: user.user_metadata?.first_name || '',
    lastName: user.user_metadata?.last_name || '',
    email: user.email || '',
  };
}

function providerError(res, response, data) {
  if (response.status === 429) return res.status(429).json({ message: 'Trop de tentatives. Réessaie dans quelques minutes.' });
  if (data?.error_code === 'email_not_confirmed') return res.status(403).json({ message: 'Confirme ton adresse e-mail avant de te connecter.' });
  return res.status(503).json({ message: 'Le service de compte est momentanément indisponible.' });
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Vary', 'Cookie');
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  const signupEnabled = process.env.ACCOUNT_SIGNUPS_ENABLED === 'true';
  if (!base || !key) return res.status(503).json({ message: 'Le service de compte est momentanément indisponible.' });
  const auth = async (path, body, accessToken) => {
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
  };
  const accessToken = readCookie(req, ACCESS_COOKIE);
  const refreshToken = readCookie(req, REFRESH_COOKIE);
  const refresh = () => auth('token?grant_type=refresh_token', { refresh_token: refreshToken });
  const clearSession = () => res.setHeader('Set-Cookie', [cookie(ACCESS_COOKIE, '', 0), cookie(REFRESH_COOKIE, '', 0)]);

  try {
    if (req.method === 'GET') {
      if (accessToken) {
        const { response, data } = await auth('user', undefined, accessToken);
        if (response.ok && data?.id) return res.status(200).json({ account: account(data), signupEnabled });
        if (response.status === 429 || response.status >= 500) return providerError(res, response, data);
      }
      if (refreshToken) {
        const { response, data } = await refresh();
        if (response.ok && data?.access_token && data.refresh_token && data.user?.id) {
          res.setHeader('Set-Cookie', sessionCookies(data));
          return res.status(200).json({ account: account(data.user), signupEnabled });
        }
        if (response.status === 429 || response.status >= 500) return providerError(res, response, data);
      }
      if (accessToken || refreshToken) clearSession();
      return res.status(200).json({ account: null, signupEnabled });
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ message: 'Méthode non autorisée.' });
    }
    if (req.headers.origin !== `https://${req.headers.host}` || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) {
      return res.status(403).json({ message: 'Requête non autorisée.' });
    }
    const { action, code } = req.body || {};
    if (action === 'signup' && !signupEnabled) {
      return res.status(403).json({ message: 'Les inscriptions sont temporairement suspendues.' });
    }
    if (action === 'logout') {
      try {
        let token = accessToken;
        if (!token && refreshToken) token = (await refresh()).data?.access_token;
        if (token) await auth('logout?scope=local', {}, token);
      } finally {
        clearSession();
      }
      return res.status(200).json({ account: null });
    }
    if (action === 'confirm') {
      const verifier = readCookie(req, CONFIRM_COOKIE);
      if (!verifier || typeof code !== 'string' || !/^[\w-]{20,128}$/.test(code)) {
        return res.status(400).json({ message: 'Confirme ton adresse depuis le lien reçu, puis connecte-toi.' });
      }
      const { response, data } = await auth('token?grant_type=pkce', { auth_code: code, code_verifier: verifier });
      const cleared = cookie(CONFIRM_COOKIE, '', 0);
      if (!response.ok || !data?.access_token || !data.refresh_token || !data.user?.id) {
        res.setHeader('Set-Cookie', cleared);
        if (response.status === 429 || response.status >= 500) return providerError(res, response, data);
        return res.status(400).json({ message: 'Ce lien a expiré ou a déjà été utilisé. Tu peux te connecter si ton adresse est confirmée.' });
      }
      res.setHeader('Set-Cookie', [...sessionCookies(data), cleared]);
      return res.status(200).json({ account: account(data.user) });
    }
    if (action !== 'login' && action !== 'signup') return res.status(400).json({ message: 'Action inconnue.' });
    const email = typeof req.body.email === 'string' ? req.body.email.trim() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password || password.length > 256) {
      return res.status(400).json({ message: 'Saisis une adresse e-mail et un mot de passe valides.' });
    }
    if (action === 'login') {
      const { response, data } = await auth('token?grant_type=password', { email, password });
      if (response.ok && data?.access_token && data.refresh_token && data.user?.id) {
        res.setHeader('Set-Cookie', sessionCookies(data));
        return res.status(200).json({ account: account(data.user) });
      }
      if (data?.error_code === 'invalid_credentials' || response.status === 401) {
        return res.status(401).json({ message: 'Adresse e-mail ou mot de passe incorrect.' });
      }
      return providerError(res, response, data);
    }

    const firstName = typeof req.body.firstName === 'string' ? req.body.firstName.trim() : '';
    const lastName = typeof req.body.lastName === 'string' ? req.body.lastName.trim() : '';
    if (!firstName || !lastName || firstName.length > 80 || lastName.length > 80) {
      return res.status(400).json({ message: 'Saisis ton prénom et ton nom (80 caractères maximum chacun).' });
    }
    if (password.length < 8) return res.status(400).json({ message: 'Choisis un mot de passe d’au moins 8 caractères.' });
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const { response, data } = await auth('signup?redirect_to=' + encodeURIComponent(CONFIRM_URL), {
      email, password,
      data: { first_name: firstName, last_name: lastName },
      code_challenge: challenge,
      code_challenge_method: 's256',
    });
    if (data?.error_code === 'weak_password') return res.status(400).json({ message: 'Choisis un mot de passe plus difficile à deviner.' });
    if (data?.error_code === 'email_address_invalid') return res.status(400).json({ message: 'Vérifie ton adresse e-mail.' });
    if (data?.error_code === 'email_address_not_authorized') {
      return res.status(503).json({ message: 'L’envoi des confirmations par e-mail est indisponible pour cette adresse.' });
    }
    if (response.ok && data?.access_token && data.refresh_token && data.user?.id) {
      res.setHeader('Set-Cookie', sessionCookies(data));
      return res.status(201).json({ account: account(data.user) });
    }
    if (!response.ok && !['user_already_exists', 'email_exists'].includes(data?.error_code)) return providerError(res, response, data);
    res.setHeader('Set-Cookie', cookie(CONFIRM_COOKIE, verifier, 24 * 60 * 60));
    return res.status(202).json({ message: 'Si cette adresse peut être inscrite, un lien de confirmation te sera envoyé. Si tu as déjà un compte, connecte-toi.' });
  } catch {
    return res.status(503).json({ message: 'Le service de compte est momentanément indisponible.' });
  }
}

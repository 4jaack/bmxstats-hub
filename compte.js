const form = document.querySelector('#account-form');
const loginMode = document.querySelector('#login-mode');
const signupMode = document.querySelector('#signup-mode');
const profileFields = document.querySelector('#profile-fields');
const password = document.querySelector('#password');
const hint = document.querySelector('#password-hint');
const submit = document.querySelector('#account-submit');
const signedOut = document.querySelector('#signed-out');
const signedIn = document.querySelector('#signed-in');
const logout = document.querySelector('#logout');
const status = document.querySelector('#account-status');
let mode = 'login';

function showStatus(message = '', error = false) {
  status.textContent = message;
  status.dataset.error = String(error);
}

function selectMode(next) {
  mode = next;
  const signup = mode === 'signup';
  loginMode.setAttribute('aria-pressed', String(!signup));
  signupMode.setAttribute('aria-pressed', String(signup));
  profileFields.hidden = !signup;
  profileFields.disabled = !signup;
  hint.hidden = !signup;
  password.autocomplete = signup ? 'new-password' : 'current-password';
  password.minLength = signup ? 8 : 0;
  password.value = '';
  submit.textContent = signup ? 'Créer mon compte' : 'Se connecter';
  showStatus();
}

function showAccount(account) {
  signedOut.hidden = Boolean(account);
  signedIn.hidden = !account;
  document.querySelector('#first-name').textContent = account?.firstName || '—';
  document.querySelector('#last-name').textContent = account?.lastName || '—';
  document.querySelector('#email').textContent = account?.email || '—';
}

async function request(payload) {
  const response = await fetch('/api/account', payload ? {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  } : undefined);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.message || 'Le service de compte est momentanément indisponible.');
  return data;
}

loginMode.addEventListener('click', () => selectMode('login'));
signupMode.addEventListener('click', () => selectMode('signup'));
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const payload = { action: mode, ...Object.fromEntries(new FormData(form)) };
  const buttons = [loginMode, signupMode, submit];
  for (const button of buttons) button.disabled = true;
  showStatus(mode === 'signup' ? 'Création du compte…' : 'Connexion…');
  try {
    const data = await request(payload);
    password.value = '';
    if (data.account) showAccount(data.account);
    showStatus(data.message);
  } catch (error) {
    showStatus(error.message, true);
  } finally {
    for (const button of buttons) button.disabled = false;
  }
});

logout.addEventListener('click', async () => {
  logout.disabled = true;
  try {
    await request({ action: 'logout' });
    form.reset();
    selectMode('login');
    showAccount(null);
    showStatus('Tu es déconnecté.');
  } catch (error) {
    showAccount(null);
    showStatus(error.message, true);
  } finally {
    logout.disabled = false;
  }
});

const url = new URL(location.href);
const confirmationCode = url.searchParams.get('code');
const confirmationError = url.searchParams.has('error');
if (url.search || url.hash) history.replaceState(null, '', url.pathname);
try {
  const data = await request(confirmationCode ? { action: 'confirm', code: confirmationCode } : undefined);
  document.querySelector('#account-modes').hidden = data.signupEnabled !== true;
  showAccount(data.account);
  showStatus(confirmationError ? 'Ce lien de confirmation est invalide ou a expiré.' : '', confirmationError);
} catch (error) {
  showAccount(null);
  showStatus(error.message, true);
}

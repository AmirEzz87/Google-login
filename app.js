import publicConfig from './config.js';

const UNAVAILABLE = 'Account linking is not available yet';
const INVALID_REQUEST = 'This linking request is invalid or expired. Start again from the Google Home app.';
class LinkingError extends Error {
  constructor(kind) { super(kind); this.kind = kind; }
}
function secureUrl(value) {
  if (typeof value !== 'string' || value.trim() !== value) throw new LinkingError('configuration');
  let url;
  try { url = new URL(value); } catch { throw new LinkingError('configuration'); }
  if (url.protocol !== 'https:' || url.username || url.password || value.includes('#') || value.includes('?')) throw new LinkingError('configuration');
  return url;
}
export function validateConfig(config) {
  if (!config || typeof config.expectedClientId !== 'string' || !config.expectedClientId.trim() || !Array.isArray(config.allowedRedirectUris) || !config.allowedRedirectUris.length) throw new LinkingError('configuration');
  secureUrl(config.authorizationEndpoint);
  for (const callback of config.allowedRedirectUris) {
    if (secureUrl(callback).href !== callback) throw new LinkingError('configuration');
  }
  if (!Number.isInteger(config.requestTimeoutMs) || config.requestTimeoutMs < 25 || config.requestTimeoutMs > 30000) throw new LinkingError('configuration');
  return config;
}
export function parseAuthorizationRequest(search, config) {
  validateConfig(config);
  const params = new URLSearchParams(search);
  const allowed = new Set(['client_id', 'redirect_uri', 'state', 'response_type', 'scope']);
  // Reject credentials, tokens, duplicate parameters and unknown query fields.
  for (const key of params.keys()) {
    if (!allowed.has(key) || params.getAll(key).length !== 1) throw new LinkingError('request');
  }
  const request = Object.fromEntries([...allowed].map(key => [key, params.get(key) ?? '']));
  if (request.client_id !== config.expectedClientId || !request.state.trim() || request.response_type !== 'code' || !config.allowedRedirectUris.includes(request.redirect_uri)) throw new LinkingError('request');
  secureUrl(request.redirect_uri);
  return Object.freeze(request);
}
export function validateRedirect(value, request, config) {
  if (typeof value !== 'string' || value.trim() !== value) throw new LinkingError('redirect');
  let url;
  try { url = new URL(value); } catch { throw new LinkingError('redirect'); }
  const expected = new URL(request.redirect_uri);
  if (!config.allowedRedirectUris.includes(request.redirect_uri) || url.origin !== expected.origin || url.pathname !== expected.pathname || url.username || url.password || value.includes('#')) throw new LinkingError('redirect');
  const params = url.searchParams;
  if ([...params.keys()].some(key => !['code', 'state'].includes(key)) || params.getAll('code').length !== 1 || params.getAll('state').length !== 1 || !params.get('code').trim() || params.get('state') !== request.state) throw new LinkingError('redirect');
  return value;
}
const ERROR_MESSAGES = Object.freeze({
  invalid_credentials: 'The email or password is incorrect. Please try again.',
  email_not_confirmed: 'Verify your email address before linking your account.',
  account_disabled: 'This account cannot be linked. Contact LUXiDOM support.',
  rate_limited: 'Too many attempts. Please wait a moment and try again.',
  timeout: 'The request timed out. Please try again.',
  network: 'Unable to connect securely. Check your connection and try again.',
  redirect: 'The linking service returned an invalid response. Please try again.',
  service: 'The linking service is temporarily unavailable. Please try again.'
});
export function createLinkingController({ config, search, view, fetchImpl = globalThis.fetch, navigate }) {
  let request, busy = false, completed = false, active = null, generation = 0;
  function initialize() {
    request = undefined;
    view.setDisabled(true);
    try { validateConfig(config); }
    catch { view.setMessage(UNAVAILABLE, 'unavailable'); return; }
    try { request = parseAuthorizationRequest(search, config); }
    catch { view.setMessage(INVALID_REQUEST, 'error'); return; }
    view.setDisabled(false);
    view.setMessage('Sign in to securely connect your LUXiDOM account to Google Home.', 'info');
  }
  async function submit() {
    if (!request || busy || completed) return;
    const credentials = view.readCredentials();
    const email = typeof credentials.email === 'string' ? credentials.email.trim() : '';
    const password = credentials.password;
    if (!email || typeof password !== 'string' || password.length === 0) {
      view.setMessage('Enter your email address and password.', 'error'); return;
    }
    busy = true;
    const current = ++generation;
    const abort = new AbortController();
    active = abort;
    view.setBusy(true);
    view.setMessage('Connecting securely…', 'info');
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; abort.abort(); }, config.requestTimeoutMs);
    const cancelled = new Promise((_resolve, reject) => {
      abort.signal.addEventListener('abort', () => reject(new LinkingError(timedOut ? 'timeout' : 'network')), { once: true });
    });
    try {
      const operation = (async () => {
        const response = await fetchImpl(config.authorizationEndpoint, {
          method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ ...request, email, password }), credentials: 'omit',
          cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal: abort.signal
        });
        let payload;
        try { payload = await response.json(); } catch { throw new LinkingError('service'); }
        if (!response.ok) {
          const known = ['invalid_credentials', 'email_not_confirmed', 'account_disabled', 'rate_limited'];
          throw new LinkingError(known.includes(payload?.error) ? payload.error : response.status === 429 ? 'rate_limited' : 'service');
        }
        return validateRedirect(payload?.redirect_url, request, config);
      })();
      const redirect = await Promise.race([operation, cancelled]);
      if (current !== generation) return;
      completed = true;
      view.clearPassword();
      view.setDisabled(true);
      view.setMessage('Returning to Google Home…', 'info');
      navigate(redirect);
    } catch (error) {
      if (current !== generation) return;
      completed = false;
      view.setDisabled(false);
      const kind = timedOut ? 'timeout' : error instanceof LinkingError ? error.kind : 'network';
      view.setMessage(ERROR_MESSAGES[kind] || ERROR_MESSAGES.service, 'error');
    } finally {
      clearTimeout(timer);
      if (current === generation) { busy = false; active = null; view.setBusy(false); }
    }
  }
  function reset() {
    generation++;
    active?.abort(); active = null; busy = false; completed = false;
    view.clearPassword(); view.setBusy(false); initialize();
  }
  return { initialize, submit, reset };
}

export function mountPage(document, window, config = publicConfig) {
  const form = document.getElementById('link-form');
  const fields = document.getElementById('credentials');
  const email = document.getElementById('email');
  const password = document.getElementById('password');
  const status = document.getElementById('status');
  const button = document.getElementById('link-button');
  let disabled = true, busy = false;
  function sync() {
    fields.disabled = disabled || busy;
    form.setAttribute('aria-busy', String(busy));
    button.textContent = busy ? 'Connecting…' : 'Sign in & link account';
  }
  const view = {
    readCredentials: () => ({ email: email.value, password: password.value }),
    clearPassword: () => { password.value = ''; },
    setDisabled: value => { disabled = value; sync(); },
    setBusy: value => { busy = value; sync(); },
    setMessage: (text, kind) => { status.textContent = text; status.dataset.kind = kind; }
  };
  const controller = createLinkingController({ config, search: window.location.search, view, fetchImpl: window.fetch.bind(window), navigate: url => window.location.assign(url) });
  form.addEventListener('submit', event => { event.preventDefault(); void controller.submit(); });
  window.addEventListener('pageshow', event => { if (event.persisted) controller.reset(); });
  window.addEventListener('pagehide', () => controller.reset());
  controller.initialize();
  return controller;
}
if (typeof document !== 'undefined' && typeof window !== 'undefined') mountPage(document, window);

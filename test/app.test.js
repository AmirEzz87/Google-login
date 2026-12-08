import test from 'node:test';
import assert from 'node:assert/strict';
import { validateConfig, parseAuthorizationRequest, validateRedirect, createLinkingController } from '../app.js';
import config from '../config.js';

const callback = 'https://oauth-redirect.googleusercontent.com/r/luxidom-003e27';
const state = 'opaque + / ? & = % # : 🏠';
const goodConfig = { authorizationEndpoint: 'https://auth.example.test/authorize', expectedClientId: 'luxidom-google-home', allowedRedirectUris: [callback], requestTimeoutMs: 50 };
const params = () => new URLSearchParams({ client_id: goodConfig.expectedClientId, redirect_uri: callback, state, response_type: 'code', scope: 'openid email' });
const resultUrl = (s = state) => `${callback}?${new URLSearchParams({ code: 'one-time-code', state: s })}`;
function harness({ search = params().toString(), settings = goodConfig, fetcher = async () => ({ ok: true, json: async () => ({ redirect_url: resultUrl() }) }) } = {}) {
  const view = { email: '  person@example.test  ', password: '  secret with spaces  ', disabled: false, busy: false, messages: [],
    readCredentials() { return { email: this.email, password: this.password }; },
    setDisabled(value) { this.disabled = value; }, setBusy(value) { this.busy = value; },
    setMessage(text, kind) { this.messages.push({ text, kind }); }, clearPassword() { this.password = ''; } };
  const calls = [], navigations = [];
  const controller = createLinkingController({ config: settings, search, view, fetchImpl: (...args) => { calls.push(args); return fetcher(...args); }, navigate: url => navigations.push(url) });
  controller.initialize();
  return { controller, view, calls, navigations };
}
test('shipped config uses the verified isolated backend and exact project callback', () => {
  assert.equal(config.authorizationEndpoint, 'https://kfywvpgsjdixkaspqdmf.supabase.co/functions/v1/luxidom-google-authorize');
  assert.equal(config.expectedClientId, 'luxidom-google-home');
  assert.deepEqual(config.allowedRedirectUris, [callback]);
  assert.ok(validateConfig(config));
});
test('valid configuration and request preserve opaque values', () => {
  assert.ok(validateConfig(goodConfig));
  assert.deepEqual(parseAuthorizationRequest(params().toString(), goodConfig), { client_id: goodConfig.expectedClientId, redirect_uri: callback, state, response_type: 'code', scope: 'openid email' });
});
for (const key of ['client_id', 'redirect_uri', 'state', 'response_type']) {
  test(`missing ${key} blocks all requests`, async () => { const p = params(); p.delete(key); const h = harness({ search: p.toString() }); await h.controller.submit(); assert.equal(h.view.disabled, true); assert.equal(h.calls.length, 0); });
}
for (const [key, value] of [['client_id','wrong'], ['response_type','token'], ['redirect_uri','https://evil.test/r/luxidom-003e27'], ['redirect_uri',callback + '/'], ['redirect_uri',callback + '?x=1'], ['redirect_uri','https://oauth-redirect.googleusercontent.com.evil.test/r/luxidom-003e27'], ['redirect_uri',callback.replace('https://','https://user:pass@')], ['email','person@example.test'], ['password','secret'], ['access_token','secret']]) {
  test(`invalid or unsafe request ${key}: ${value} is rejected`, () => { const p = params(); p.set(key, value); assert.throws(() => parseAuthorizationRequest(p.toString(), goodConfig)); });
}
test('blank state blocks requests without trimming nonblank state', async () => {
  const p = params(); p.set('state', '   '); const h = harness({ search: p.toString() });
  await h.controller.submit(); assert.equal(h.calls.length, 0); assert.equal(h.view.disabled, true);
});
for (const requestTimeoutMs of [0, 24, 30001, Infinity]) {
  test(`timeout outside bounded configuration is rejected: ${requestTimeoutMs}`, () => assert.throws(() => validateConfig({ ...goodConfig, requestTimeoutMs })));
}
test('missing allowlist blocks requests', async () => { const h = harness({ settings: { ...goodConfig, allowedRedirectUris: [] } }); await h.controller.submit(); assert.equal(h.calls.length, 0); assert.equal(h.view.disabled, true); });
test('unknown backend error cannot leak a raw message', async () => {
  const h = harness({ fetcher: async () => ({ ok: false, status: 500, json: async () => ({ error: 'PRIVATE unknown error', message: '<script>PRIVATE</script>' }) }) });
  await h.controller.submit(); assert.doesNotMatch(h.view.messages.at(-1).text, /PRIVATE|<script>/); assert.equal(h.navigations.length, 0);
});
test('timeout also bounds stalled JSON parsing', async () => {
  const h = harness({ fetcher: async () => ({ ok: true, json: () => new Promise(() => {}) }) });
  await h.controller.submit(); assert.match(h.view.messages.at(-1).text, /timed out/); assert.equal(h.view.busy, false); assert.equal(h.calls[0][1].signal.aborted, true);
});
test('completed submissions cannot issue a second code request', async () => { const h = harness(); await h.controller.submit(); await h.controller.submit(); assert.equal(h.calls.length, 1); });
test('duplicate OAuth parameters rejected', () => { const p = params(); p.append('state', state); assert.throws(() => parseAuthorizationRequest(p.toString(), goodConfig)); });
test('optional scope remains empty when omitted', () => { const p = params(); p.delete('scope'); assert.equal(parseAuthorizationRequest(p.toString(), goodConfig).scope, ''); });
test('unconfigured frontend truthfully disables submission', async () => { const h = harness({ settings: { ...config, authorizationEndpoint: '' } }); await h.controller.submit(); assert.equal(h.calls.length, 0); assert.equal(h.view.disabled, true); assert.match(h.view.messages.at(-1).text, /Account linking is not available yet/); });
for (const endpoint of ['http://auth.example.test/authorize','https://user:pass@auth.example.test/authorize','https://auth.example.test/authorize?key=secret', 'https://auth.example.test/authorize?', 'https://auth.example.test/authorize#']) {
  test(`unsafe endpoint rejected: ${endpoint}`, () => assert.throws(() => validateConfig({ ...goodConfig, authorizationEndpoint: endpoint })));
}
test('POST preserves password and all original OAuth data, trims email and clears successful password', async () => {
  const h = harness(); await h.controller.submit();
  const [url, options] = h.calls[0];
  assert.equal(url, goodConfig.authorizationEndpoint); assert.equal(options.method, 'POST');
  assert.equal(options.credentials, 'omit'); assert.equal(options.redirect, 'error'); assert.equal(options.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(options.body), { ...Object.fromEntries(params()), email: 'person@example.test', password: '  secret with spaces  ' });
  assert.equal(h.navigations[0], resultUrl()); assert.equal(h.view.password, ''); assert.equal(h.view.busy, false);
});
for (const url of [resultUrl('changed'), resultUrl().replace('oauth-redirect.googleusercontent.com','evil.test'), resultUrl().replace('/r/luxidom-003e27','/r/other'), callback + '?state=x', callback + '?' + new URLSearchParams({state,code:''}), resultUrl() + '&code=duplicate', resultUrl() + '#fragment', resultUrl() + '#', resultUrl() + '&access_token=secret']) {
  test(`unsafe returned redirect never navigates: ${url}`, async () => {
    assert.throws(() => validateRedirect(url, parseAuthorizationRequest(params().toString(), goodConfig), goodConfig));
    const h = harness({ fetcher: async () => ({ ok: true, json: async () => ({ redirect_url: url }) }) }); await h.controller.submit(); assert.equal(h.navigations.length, 0); assert.equal(h.view.busy, false);
  });
}
test('empty credentials do not send requests; whitespace password is not trimmed', async () => { const h = harness(); h.view.email = ' '; await h.controller.submit(); assert.equal(h.calls.length, 0); h.view.email = 'person@example.test'; h.view.password = '   '; await h.controller.submit(); assert.equal(h.calls.length, 1); assert.equal(JSON.parse(h.calls[0][1].body).password, '   '); });
test('duplicate submissions are suppressed', async () => { let release; const h = harness({ fetcher: () => new Promise(resolve => { release = resolve; }) }); const pending = h.controller.submit(); await h.controller.submit(); assert.equal(h.calls.length, 1); release({ ok: true, json: async () => ({ redirect_url: resultUrl() }) }); await pending; });
for (const failure of ['network', 'backend', 'timeout', 'malformed']) {
  test(`${failure} errors are safe and allow retry`, async () => {
    let attempt = 0;
    const h = harness({ fetcher: async (_url, options) => {
      if (++attempt > 1) return { ok: true, json: async () => ({ redirect_url: resultUrl() }) };
      if (failure === 'network') throw new Error('PRIVATE upstream detail');
      if (failure === 'backend') return { ok: false, status: 401, json: async () => ({ error: 'invalid_credentials', message: 'PRIVATE upstream detail' }) };
      if (failure === 'malformed') return { ok: true, json: async () => { throw new Error('PRIVATE upstream detail'); } };
      return new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(new DOMException('PRIVATE upstream detail', 'AbortError'))));
    } });
    await h.controller.submit(); assert.equal(h.navigations.length, 0); assert.equal(h.view.busy, false); assert.equal(h.view.disabled, false); assert.doesNotMatch(h.view.messages.at(-1).text, /PRIVATE/);
    if (failure === 'backend') assert.match(h.view.messages.at(-1).text, /email or password/i);
    if (failure === 'timeout') assert.match(h.view.messages.at(-1).text, /timed out/i);
    await h.controller.submit(); assert.equal(h.navigations.length, 1);
  });
}
test('bfcache reset aborts stale work, clears password and permits new attempt', async () => {
  let resolve;
  const h = harness({ fetcher: () => new Promise(r => { resolve = r; }) });
  const pending = h.controller.submit(); const signal = h.calls[0][1].signal;
  h.controller.reset(); assert.equal(signal.aborted, true); assert.equal(h.view.password, ''); assert.equal(h.view.busy, false);
  resolve({ ok: true, json: async () => ({ redirect_url: resultUrl() }) }); await pending; assert.equal(h.navigations.length, 0); assert.equal(h.view.disabled, false);
});

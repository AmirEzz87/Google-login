// Optional real Chrome check using only built-in Node APIs and DevTools Protocol.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { startServer } from './serve.js';

const chromePath = process.env.CHROME_PATH || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome');
const profile = await mkdtemp(join(tmpdir(), 'luxidom-smoke-'));
const server = await startServer(0);
let child, socket;
try {
  child = spawn(chromePath, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const wsUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Chrome startup timed out')), 20000);
    let output = '';
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.stderr.on('data', chunk => { output += chunk; const match = output.match(/DevTools listening on (ws:\/\/\S+)/); if (match) { clearTimeout(timer); resolve(match[1]); } });
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`Chrome exited before startup: ${code}`)); });
  });
  socket = new WebSocket(wsUrl);
  await once(socket, 'open');
  let next = 0;
  const pending = new Map();
  socket.addEventListener('message', event => {
    const data = JSON.parse(event.data);
    const entry = pending.get(data.id);
    if (!entry) return;
    clearTimeout(entry.timer); pending.delete(data.id);
    if (data.error) entry.reject(new Error(JSON.stringify(data.error))); else entry.resolve(data.result);
  });
  function send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++next;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`DevTools timeout: ${method}`)); }, 15000);
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const evaluate = async expression => {
    const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (response.exceptionDetails) throw new Error(JSON.stringify(response.exceptionDetails));
    return response.result.value;
  };
  await send('Page.enable', {}, sessionId);
  for (const [name, width, height] of [['desktop', 1440, 1000], ['mobile', 390, 844], ['narrow', 280, 740]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: name !== 'desktop' }, sessionId);
    await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` }, sessionId);
    let ready = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await evaluate(`document.readyState === 'complete' && Boolean(document.getElementById('link-form'))`)) { ready = true; break; }
      await delay(50);
    }
    assert.ok(ready, 'Page finished loading');
    const info = await evaluate(`(async () => {
      const module = await import('./app.js');
      return { title: document.title, status: document.getElementById('status').textContent,
        disabled: document.getElementById('credentials').disabled,
        formBusy: document.getElementById('link-form').getAttribute('aria-busy'),
        logoLoaded: document.querySelector('.logo').naturalWidth,
        overflow: document.documentElement.scrollWidth > innerWidth,
        controllerExport: typeof module.createLinkingController,
        externalResources: performance.getEntriesByType('resource').filter(r => !r.name.startsWith(location.origin)).length };
    })()`);
    assert.equal(info.status, 'Account linking is not available yet');
    assert.equal(info.disabled, true); assert.equal(info.formBusy, 'false');
    assert.equal(info.logoLoaded, 512); assert.equal(info.overflow, false);
    assert.equal(info.controllerExport, 'function'); assert.equal(info.externalResources, 0);
    console.log(`PASS ${name} ${width}x${height}: disabled truthful status, logo loaded, module executed, no horizontal overflow, no external resources`);
  }
  // Exercise the actual DOM adapter and submit event with a test-only backend boundary.
  const flow = await evaluate(`(async () => {
    const { mountPage } = await import('./app.js');
    const callback = 'https://oauth-redirect.googleusercontent.com/r/luxidom-003e27';
    const state = 'browser + & % / 🏠';
    const params = new URLSearchParams({ client_id: 'luxidom-google-home', redirect_uri: callback, state, response_type: 'code', scope: 'home' });
    const calls = [], navigations = [];
    const fakeWindow = {
      location: { search: '?' + params, assign: url => navigations.push(url) },
      fetch: async (url, options) => { calls.push({ url, body: JSON.parse(options.body) }); return { ok: true, json: async () => ({ redirect_url: callback + '?' + new URLSearchParams({ code: 'test-only-code', state }) }) }; },
      addEventListener: window.addEventListener.bind(window)
    };
    mountPage(document, fakeWindow, { authorizationEndpoint: 'https://auth.example.test/authorize', expectedClientId: 'luxidom-google-home', allowedRedirectUris: [callback], requestTimeoutMs: 1000 });
    document.getElementById('email').value = 'person@example.test';
    document.getElementById('password').value = '  browser password  ';
    document.getElementById('link-form').requestSubmit();
    await new Promise(resolve => setTimeout(resolve, 0));
    const success = { password: document.getElementById('password').value, disabled: document.getElementById('credentials').disabled, status: document.getElementById('status').textContent };
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    return { calls, navigations, success, resetDisabled: document.getElementById('credentials').disabled };
  })()`);
  assert.equal(flow.calls.length, 1);
  assert.equal(flow.calls[0].body.password, '  browser password  ');
  assert.equal(flow.calls[0].body.state, 'browser + & % / 🏠');
  assert.equal(flow.navigations.length, 1);
  assert.equal(flow.success.password, ''); assert.equal(flow.success.disabled, true);
  assert.equal(flow.success.status, 'Returning to Google Home…');
  assert.equal(flow.resetDisabled, false);
  console.log('PASS real DOM adapter: native form submit, test-only JSON backend boundary, preserved password/state, validated navigation, password clearing and bfcache reset');
} finally {
  socket?.close();
  if (child && child.exitCode === null) { child.kill(); await Promise.race([once(child, 'exit'), delay(5000)]); }
  await new Promise(resolve => server.close(resolve));
  try { await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { console.warn('Could not fully remove temporary Chrome profile:', profile); }
}

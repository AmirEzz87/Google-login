import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../tools/serve.js';

test('static preview serves HTML, scripts, styling and verified PNG with restrictive headers', async () => {
  const server = await startServer(0);
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    for (const file of ['/', '/app.js', '/config.js', '/style.css', '/assets/luxidom_logo.png']) {
      const response = await fetch(base + file);
      assert.equal(response.status, 200, file);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
      assert.match(response.headers.get('content-security-policy'), /connect-src https:\/\/kfywvpgsjdixkaspqdmf\.supabase\.co(?:;|$)/);
      if (file === '/') {
        const html = await response.text();
        assert.match(html, /<html lang="en">/);
        assert.match(html, /<fieldset id="credentials" disabled>/);
        assert.match(html, /Account linking is not available yet/);
        assert.doesNotMatch(html, /(?:src|href)="https?:/);
      } else if (file.endsWith('.png')) {
        const bytes = Buffer.from(await response.arrayBuffer());
        assert.equal(bytes.readUInt32BE(16), 512); assert.equal(bytes.readUInt32BE(20), 512);
      } else { await response.arrayBuffer(); }
    }
  } finally { await new Promise(resolve => server.close(resolve)); }
});
test('preview does not expose repository internals or nonpublic files', async () => {
  const server = await startServer(0);
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    for (const path of ['/.git/config', '/README.md', '/test/app.test.js', '/package.json', '/_headers']) {
      const response = await fetch(base + path); assert.equal(response.status, 404); await response.text();
    }
    const response = await fetch(base + '/', { method: 'POST' }); assert.equal(response.status, 404); await response.text();
  } finally { await new Promise(resolve => server.close(resolve)); }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import config from '../config.js';
import { startServer } from '../tools/serve.js';

test('enabled login page CSP permits only its configured authorization origin', async () => {
  const server = await startServer(0);
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/`);
    const policy = response.headers.get('content-security-policy');
    const connect = policy.split(';').map(part => part.trim().split(/\s+/)).find(parts => parts[0] === 'connect-src');
    assert.deepEqual(connect.slice(1), [new URL(config.authorizationEndpoint).origin]);
    assert.match(policy, /default-src 'none'/);
    assert.match(policy, /form-action 'none'/);
    assert.match(policy, /frame-ancestors 'none'/);
    await response.arrayBuffer();
  } finally { await new Promise(resolve => server.close(resolve)); }
});

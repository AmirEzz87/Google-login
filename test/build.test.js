import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
test('deployment build exposes only the exact public manifest with identical file contents', async () => {
  execFileSync(process.execPath, ['tools/build.js'], { cwd: root });
  assert.deepEqual((await readdir(new URL('../dist/', import.meta.url))).sort(), ['_headers', 'app.js', 'assets', 'config.js', 'index.html', 'style.css']);
  assert.deepEqual(await readdir(new URL('../dist/assets/', import.meta.url)), ['luxidom_logo.png']);
  for (const asset of ['_headers', 'app.js', 'config.js', 'index.html', 'style.css', 'assets/luxidom_logo.png']) {
    assert.deepEqual(await readFile(new URL('../dist/' + asset, import.meta.url)), await readFile(new URL('../' + asset, import.meta.url)));
  }
});

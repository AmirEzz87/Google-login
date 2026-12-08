// Explicit public-asset bundle: never publish repository tools, tests or metadata.
import { mkdir, copyFile, rm, readdir, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'dist');
const assets = ['index.html', 'app.js', 'config.js', 'style.css', '_headers', 'assets/luxidom_logo.png'];
await rm(output, { recursive: true, force: true });
for (const asset of assets) {
  const dest = path.join(output, asset);
  await mkdir(path.dirname(dest), { recursive: true });
  await copyFile(path.join(root, asset), dest);
  if ((await stat(dest)).size === 0) throw new Error(`Empty public asset: ${asset}`);
}
const top = await readdir(output);
if (top.some(name => !['index.html', 'app.js', 'config.js', 'style.css', '_headers', 'assets'].includes(name))) throw new Error('Unexpected deployment file');
console.log(`Built ${assets.length} public assets into dist/. No repository internals included.`);

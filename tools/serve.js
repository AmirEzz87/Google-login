// Dependency-free local preview. Not a production authorization service.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve, extname } from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const publicFiles = new Set(['index.html', 'app.js', 'config.js', 'style.css', 'assets/luxidom_logo.png']);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png' };
export function startServer(port = 4173) {
  const server = createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, 'http://localhost').pathname;
      const file = pathname === '/' ? 'index.html' : pathname.slice(1);
      if (!['GET', 'HEAD'].includes(req.method) || !publicFiles.has(file)) { res.writeHead(404); res.end('Not found'); return; }
      const headers = (await readFile(resolve(root, '_headers'), 'utf8')).split('\n').slice(1).filter(line => line.trim()).map(line => {
        const separator = line.indexOf(':'); return [line.slice(0, separator).trim(), line.slice(separator + 1).trim()];
      });
      const body = await readFile(resolve(root, file));
      res.writeHead(200, { ...Object.fromEntries(headers), 'Content-Type': types[extname(file)] });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch { res.writeHead(500); res.end('Preview unavailable'); }
  });
  return new Promise((resolveServer, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', () => resolveServer(server)); });
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const server = await startServer(Number(process.env.PORT || 4173));
  console.log(`LUXiDOM static preview: http://127.0.0.1:${server.address().port}`);
}

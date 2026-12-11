// server.mjs — Zero-dependency static server for the RAIN RFID Silicon Deep Dive
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT ? Number(process.env.PORT) : 8915;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.mjs':  'application/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg':  'image/svg+xml',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.json': 'application/json; charset=utf-8',
  '.cir':  'text/plain; charset=utf-8',
  '.v':    'text/plain; charset=utf-8',
  '.wat':  'text/plain; charset=utf-8',
};

const ROUTES = {
  '/': '/web/index.html',
  '/index.html': '/web/index.html',
  '/vendor/eecircuit-engine.mjs': '/node_modules/eecircuit-engine/dist/eecircuit-engine.mjs',
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const mapped = ROUTES[urlPath] || urlPath;
  const fullPath = path.normalize(path.join(__dirname, mapped));

  if (!fullPath.startsWith(__dirname)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(fullPath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found: ' + urlPath);
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`RAIN RFID Silicon Deep Dive running at http://127.0.0.1:${PORT}`);
});

#!/usr/bin/env node
/* Minimal static server for local Playwright runs. Serves the repo root
 * so both /docs/index.html and /template.html resolve exactly as they do in
 * production (project-site style: site root, /docs/ sub-path). */
import { createServer } from 'node:http';
import { existsSync, statSync, readFileSync } from 'node:fs';
import { extname } from 'node:path';

const PORT = Number(process.argv[2] ?? process.env.PORT ?? 8931);
const ROOT = process.cwd();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

function send(res, status, body, type) {
  res.writeHead(status, { 'Content-Type': type || 'text/plain', 'Cache-Control': 'no-cache' });
  res.end(typeof body === 'string' ? body : Buffer.from(body));
}

const server = createServer((req, res) => {
  let urlPath = req.url.split('?')[0].split('#')[0];
  if (urlPath.endsWith('/') || urlPath === '') urlPath += 'index.html';
  let filePath = ROOT + urlPath;

  // Serve /docs/... exactly as requested (index.html lives there).
  try {
    const stat = statSync(filePath);
    if (stat.isDirectory()) filePath += '/index.html';
    const mime = MIME[extname(filePath).toLowerCase()] || 'application/octet-stream';
    const body = readFileSync(filePath);
    send(res, 200, body, mime);
  } catch (_) {
    send(res, 404, `Not found: ${urlPath}`);
  }
});

server.listen(PORT, () => {
  process.stdout.write(`Static server listening on http://localhost:${PORT}/\n`);
});
server.on('error', (err) => {
  process.stderr.write(`Server error: ${err.message}\n`);
  process.exit(1);
});

#!/usr/bin/env node
/* Minimal static server for local Playwright runs. Serves the repo root
 * so both /docs/index.html and /template.html resolve exactly as they do in
 * production (project-site style: site root, /docs/ sub-path). */
import { createServer } from 'node:http';
import { statSync, readFileSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';

const PORT = Number(process.argv[2] ?? process.env.PORT ?? 8931);
const ROOT = resolve(process.cwd());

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

function resolveSafePath(urlPath) {
  // Strip query/hash and decode, then resolve within ROOT only.
  const decoded = decodeURIComponent(urlPath.split('?')[0].split('#')[0]);
  const candidate = resolve(ROOT, `.${decoded}`);
  if (candidate !== ROOT && !candidate.startsWith(ROOT + sep)) return null;
  return candidate;
}

const server = createServer((req, res) => {
  let safePath;
  try {
    safePath = resolveSafePath(req.url ?? '/');
  } catch {
    // Ignore malformed URL encoding and reject the request.
    send(res, 400, 'Bad request');
    return;
  }
  if (!safePath) {
    send(res, 403, 'Forbidden');
    return;
  }

  try {
    let filePath = safePath;
    if (statSync(filePath).isDirectory()) filePath = join(filePath, 'index.html');
    const mime = MIME[extname(filePath).toLowerCase()] || 'application/octet-stream';
    const body = readFileSync(filePath);
    send(res, 200, body, mime);
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      process.stderr.write(`Static server request error: ${error.message}\n`);
    }
    send(res, 404, 'Not found');
  }
});

server.listen(PORT, () => {
  process.stdout.write(`Static server listening on http://localhost:${PORT}/\n`);
});
server.on('error', (err) => {
  process.stderr.write(`Server error: ${err.message}\n`);
  process.exit(1);
});
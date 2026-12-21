/**
 * Tuntasin — Local Monitor Server (0 dependencies)
 * Menjalankan web monitor lokal di http://localhost:8787 dengan Server-Sent Events (SSE).
 *
 * Cara jalankan: node monitor-server.mjs (atau klik 2x start-monitor.bat)
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.MONITOR_PORT) || 8787;

let latestState = {
  running: false,
  phase: 'idle',
  taskCount: 0,
  errorCount: 0,
  lastError: '',
  lastAction: 'Menunggu sinkronisasi dari ekstensi Tuntasin...',
  logs: [],
  followsThisHour: 0,
  followsToday: 0,
  maxPerHour: 10,
  maxPerDay: 100,
  pauseType: null,
  pauseUntil: 0,
};

const sseClients = new Set();

// Antrean perintah Start/Stop dari panel kontrol lokal (http://127.0.0.1:8787/control).
// Diambil sekali (one-shot) oleh service worker ekstensi lewat GET /api/command.
let pendingCommand = null;
let cmdSeq = 0;

function broadcastSSE(data) {
  const payload = `data: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.png':  'image/png',
};

const server = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];

  const reqOrigin = req.headers.origin || '';
  const isExtOrigin = /^(chrome-extension|extension):\/\//i.test(reqOrigin);
  const monitorToken = process.env.MONITOR_TOKEN || '';
  const reqToken = req.headers['x-monitor-token'] || new URL(req.url || '/', 'http://127.0.0.1').searchParams.get('token') || '';
  const hasValidToken = monitorToken ? reqToken === monitorToken : false;

  // CORS hanya untuk origin ekstensi (atau localhost sendiri)
  if (isExtOrigin) {
    res.setHeader('Access-Control-Allow-Origin', reqOrigin);
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Monitor-Token');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // Push update state dari ekstensi sw.js
  if (req.method === 'POST' && url.split('?')[0] === '/api/push') {
    if (monitorToken ? !hasValidToken : !isExtOrigin) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'Forbidden' }));
    }
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 512000) req.destroy();
    });
    req.on('end', () => {
      try {
        latestState = JSON.parse(body);
        broadcastSSE(latestState);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end('{"ok":false}');
      }
    });
    return;
  }

  // Panel kontrol lokal: kirim perintah Start/Stop bot (POST) & ekstensi polling (GET).
  if (url.split('?')[0] === '/api/command') {
    if (monitorToken && !hasValidToken) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Forbidden' }));
      return;
    }
    if (req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; if (body.length > 4096) req.destroy(); });
      req.on('end', () => {
        let action = '';
        try { action = String(JSON.parse(body || '{}').action || '').toLowerCase(); } catch {}
        if (action !== 'start' && action !== 'stop') {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'action harus start atau stop' }));
          return;
        }
        pendingCommand = { id: String(++cmdSeq), action, at: Date.now() };
        console.log(`[Monitor Server] Perintah dari panel kontrol: ${action} (#${pendingCommand.id})`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, queued: pendingCommand }));
      });
      return;
    }
    if (req.method === 'GET') {
      const cmd = pendingCommand;
      pendingCommand = null;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(cmd ? { ok: true, ...cmd } : { ok: true, action: '' }));
      return;
    }
  }

  // Ambil snapshot JSON terbaru
  if (req.method === 'GET' && url.split('?')[0] === '/api/state') {
    if (monitorToken && !hasValidToken) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'Forbidden' }));
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(latestState));
    return;
  }

  // Real-time Server-Sent Events stream
  if (req.method === 'GET' && url.split('?')[0] === '/api/stream') {
    if (monitorToken && !hasValidToken) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'Forbidden' }));
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    });
    res.write(`data: ${JSON.stringify(latestState)}\n\n`);
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
    return;
  }

  // Static files (dashboard.html, dashboard.css, dashboard.js, icons/*)
  const relPath =
    url === '/' ? 'dashboard.html'
    : url === '/control' ? 'monitor-control.html'
    : url === '/favicon.ico' ? 'icons/icon32.png'
    : url.replace(/^\/+/, '');
  const safePath = path.normalize(path.join(__dirname, relPath));
  if (!safePath.startsWith(__dirname)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(safePath, (err, content) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(safePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(content);
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[Monitor Server] Berjalan di http://localhost:${PORT}`);
  console.log('[Monitor Server] Pastikan ekstensi Tuntasin aktif di browser.');
});

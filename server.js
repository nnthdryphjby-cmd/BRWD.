/* =====================================================================
   BRWD. SERVER
   ---------------------------------------------------------------------
   Start it with:   npm start        then open  http://localhost:3000
   Needs Node.js 22.13 or newer (uses Node's built-in SQLite, so there
   is nothing else to install).

   What it does:
     1. Opens (or creates) the database file  data/brwd.db
     2. Serves the website from the  public/  folder
     3. Answers the page's requests at  /api/...  and checks permissions
   ===================================================================== */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');

let DatabaseSync;
try {
// hide Node's "SQLite is experimental" notice (it is harmless), even when run as plain `node server.js`
const _emitWarning = process.emitWarning;
process.emitWarning = (w, ...rest) => (String(w).includes('SQLite') ? undefined : _emitWarning.call(process, w, ...rest));
  ({ DatabaseSync } = require('node:sqlite'));
} catch (e) {
  console.error('\n  BRWD. needs Node.js 22.13 or newer (for the built-in SQLite).');
  console.error('  You have ' + process.version + '. Download the LTS version from https://nodejs.org\n');
  process.exit(1);
}
const { createCore } = require('./public/brwd-core.js');

// =====================================================================
// 1. SETTINGS
// =====================================================================
const BASE_PORT = Number(process.env.PORT) || 3000;
let PORT = BASE_PORT; // moves up (3001, 3002…) if the port is already taken
const PUBLIC = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'brwd.db');
const COOKIE = 'brwd_sid';

// =====================================================================
// 2. DATABASE: open data/brwd.db and wrap it for the core
// =====================================================================
fs.mkdirSync(DATA_DIR, { recursive: true });
const sqlite = new DatabaseSync(DB_FILE);
const cache = new Map();
const prep = (sql) => {
  let s = cache.get(sql);
  if (!s) {
    s = sqlite.prepare(sql);
    cache.set(sql, s);
  }
  return s;
};
const db = {
  exec: (sql) => {
    if (/^\s*(DROP|CREATE)/i.test(sql)) cache.clear();
    sqlite.exec(sql);
  },
  all: (sql, p) => prep(sql).all(...(p || [])),
  get: (sql, p) => prep(sql).get(...(p || [])),
  run: (sql, p) => ({ id: Number(prep(sql).run(...(p || [])).lastInsertRowid) }),
};
const core = createCore(db, {
  now: () => Date.now(),
  hash: (pw, salt) => crypto.scryptSync(String(pw), String(salt), 32).toString('hex'),
  randomToken: () => crypto.randomBytes(24).toString('hex'),
  randomCode: (n) => {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = '';
    for (const b of crypto.randomBytes(n)) s += abc[b % abc.length];
    return s;
  },
});
core.ensure();

// =====================================================================
// 3. SMALL HELPERS: cookies, JSON replies, reading the request body
// =====================================================================
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
};
function tokenOf(req) {
  const m = (req.headers.cookie || '').match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([a-f0-9]+)'));
  return m ? m[1] : '';
}
function sendJSON(res, code, body, cookie) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  if (cookie !== undefined)
    headers['Set-Cookie'] = cookie
      ? `${COOKIE}=${cookie}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`
      : `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
  res.writeHead(code, headers);
  res.end(JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 2e6) {
        reject(new Error('Too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString() || '{}'));
      } catch (e) {
        reject(e);
      }
    });
  });
}

// the address phones should open (used for the "scan to open BRWD." QR code)
//   1. PUBLIC_URL, if you host BRWD. online (e.g. PUBLIC_URL=https://brwd.example.com)
//   2. the address this page was opened with, if it isn't "localhost"
//   3. this computer's Wi-Fi / Ethernet address, skipping virtual adapters
//      (VirtualBox, VMware, WSL, Hyper-V, Docker, VPNs) that phones can't reach
const VIRTUAL = /virtual|vbox|vmware|vethernet|hyper-v|wsl|docker|br-|veth|tailscale|zerotier|utun|tun|tap|bluetooth|loopback|vpn/i;
function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const i of list || []) {
      if (i.family !== 'IPv4' || i.internal || i.address.startsWith('169.254.')) continue;
      let score = 0;
      if (/^192\.168\./.test(i.address)) score += 3;
      else if (/^10\./.test(i.address)) score += 2;
      else if (/^172\.(1[6-9]|2\d|3[01])\./.test(i.address)) score += 1;
      if (/wi-?fi|wlan|wireless|^en\d|^eth|ethernet/i.test(name)) score += 3;
      if (VIRTUAL.test(name)) score -= 10;
      out.push({ name, address: i.address, score });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}
function siteURL(req) {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/?$/, '/');
  const host = String((req && req.headers.host) || '');
  if (host && !/^(localhost|127\.|\[::1\])/i.test(host)) return 'http://' + host + '/';
  const best = lanAddresses()[0];
  return best ? 'http://' + best.address + ':' + PORT + '/' : 'http://localhost:' + PORT + '/';
}

// =====================================================================
// 4. ROUTES
//   GET  /api/hello        -> lets the page know the server is running
//   GET  /api/state?rev=N  -> everything this person is allowed to see
//   POST /api/act          -> { name, args }: run one action
//   anything else          -> a file from public/
// =====================================================================
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/api/hello') return sendJSON(res, 200, { brwd: true, url: siteURL(req) });
    if (url.pathname === '/api/state' && req.method === 'GET') {
      const token = tokenOf(req),
        since = Number(url.searchParams.get('rev'));
      if (since && since === core.rev()) return sendJSON(res, 200, { unchanged: true });
      return sendJSON(res, 200, { state: core.snapshot(token) });
    }
    if (url.pathname === '/api/act' && req.method === 'POST') {
      const body = await readBody(req);
      let token = tokenOf(req);
      const r = core.act(token, String(body.name || ''), body.args || {});
      let cookie;
      if (r.ok && r.data && r.data.token) {
        token = r.data.token;
        cookie = token;
        delete r.data.token;
      }
      if (r.ok && r.data && r.data.logout) {
        token = '';
        cookie = '';
      }
      r.state = core.snapshot(token);
      return sendJSON(res, 200, r, cookie);
    }
    // static files
    let file = path.normalize(
      path.join(PUBLIC, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)),
    );
    if (!file.startsWith(PUBLIC)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }
    fs.readFile(file, (err, buf) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        return res.end('Not found');
      }
      res.writeHead(200, {
        'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
      res.end(buf);
    });
  } catch (e) {
    sendJSON(res, 500, { ok: false, error: 'Server error: ' + e.message });
  }
});

// Start listening. If the port is taken (usually an earlier BRWD. window that is still running),
// say so and move to the next free port instead of crashing.
function isBrwd(port) {
  return new Promise((resolve) => {
    const r = http.get({ host: '127.0.0.1', port, path: '/api/hello', timeout: 800 }, (res) => {
      let t = '';
      res.on('data', (c) => (t += c));
      res.on('end', () => resolve(t.includes('"brwd"')));
    });
    r.on('error', () => resolve(false));
    r.on('timeout', () => (r.destroy(), resolve(false)));
  });
}
const busy = [];
server.on('error', async (err) => {
  if (err.code !== 'EADDRINUSE' || PORT - BASE_PORT >= 20) {
    console.error('\n  BRWD. could not start: ' + err.message + '\n');
    process.exit(1);
  }
  busy.push({ port: PORT, brwd: await isBrwd(PORT) });
  PORT += 1;
  server.listen(PORT);
});
server.on('listening', () => {
  const lans = lanAddresses().filter((a) => a.score > -5);
  console.log('\n  ☕  BRWD. is running');
  for (const b of busy)
    console.log(
      '     Port ' + b.port + ' was busy' +
        (b.brwd ? ' (another BRWD. window is already running there)' : ' (used by another program)') +
        ', so this one uses ' + PORT + '.'
    );
  if (busy.some((b) => b.brwd))
    console.log('     To go back to one window: stop the other one (Ctrl + C in its terminal), then run this again.');
  console.log('     On this computer:  http://localhost:' + PORT);
  if (process.env.PUBLIC_URL) console.log('     Public address:    ' + siteURL());
  else if (lans.length) {
    console.log('     On your phone:     http://' + lans[0].address + ':' + PORT + '   (same Wi-Fi as this computer)');
    for (const a of lans.slice(1)) console.log('                        http://' + a.address + ':' + PORT + '   (' + a.name + ')');
  } else console.log('     Not on a network yet, so phones can’t reach it. Connect to Wi-Fi and restart.');
  console.log('     Database file:     ' + DB_FILE);
  console.log('\n  Press Ctrl + C to stop.\n');
});
server.listen(PORT);
process.on('SIGINT', () => {
  sqlite.close();
  process.exit(0);
});

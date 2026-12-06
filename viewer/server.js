// Docs viewer — read/edit markdown with single-user login, git history graph, and an MCP endpoint for agents.
// Security rules: see .claude/skills/security/SKILL.md

import http from 'node:http';
import { promises as fs, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createStore, HttpError, MAX_FILE_BYTES } from './store.js';
import { createMcpHandler } from './mcp.js';

const scryptP = promisify(crypto.scrypt);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ---------- config ----------
loadDotEnv(path.join(__dirname, '.env'));

const PORT = Number(process.env.PORT || 3131);
const HOST = process.env.HOST || '127.0.0.1';
const REPO_ROOT = path.resolve(process.env.DOCS_ROOT || path.join(__dirname, '..'));
const VIEWER_USER = process.env.VIEWER_USER || '';
const VIEWER_PASS_HASH = process.env.VIEWER_PASS_HASH || '';
const SESSION_SECRET = process.env.SESSION_SECRET || '';
const COOKIE_SECURE = process.env.COOKIE_SECURE === 'true';
const TRUST_PROXY = process.env.TRUST_PROXY === 'true';
const SESSION_DAYS = Number(process.env.SESSION_DAYS || 7);
const GIT_AUTOCOMMIT = process.env.GIT_AUTOCOMMIT !== 'false';
const WEB_AUTHOR = {
  name: process.env.GIT_AUTHOR_NAME || 'docs-viewer',
  email: process.env.GIT_AUTHOR_EMAIL || 'docs-viewer@localhost',
  via: 'viewer',
};
const MCP_AUTHOR = {
  name: process.env.MCP_AUTHOR_NAME || 'mcp-agent',
  email: process.env.MCP_AUTHOR_EMAIL || 'mcp-agent@localhost',
  via: 'mcp',
};
// MCP: enabled only when MCP_TOKEN is set; agents connect to /mcp/<MCP_TOKEN> with no login
const MCP_TOKEN = process.env.MCP_TOKEN || '';

// skills ซ่อนไว้ก่อน — ตั้ง SHOW_SKILLS=true ใน .env เพื่อให้แสดงและแก้ได้
const SHOW_SKILLS = process.env.SHOW_SKILLS === 'true';
const READ_ROOTS = SHOW_SKILLS ? ['docs', '.claude/skills'] : ['docs'];
const CREATE_ROOTS = ['docs'];
const MAX_BODY_BYTES = MAX_FILE_BYTES + 64 * 1024;
const COOKIE_NAME = 'dv_session';

if (!VIEWER_USER || !VIEWER_PASS_HASH.startsWith('scrypt:') || SESSION_SECRET.length < 32) {
  console.error('[config] ต้องตั้ง VIEWER_USER, VIEWER_PASS_HASH (scrypt:...) และ SESSION_SECRET (>= 32 ตัวอักษร) ใน .env');
  console.error('         สร้าง hash ด้วย: node hash-password.js');
  process.exit(1);
}
if (MCP_TOKEN && !/^[A-Za-z0-9_-]{32,}$/.test(MCP_TOKEN)) {
  console.error('[config] MCP_TOKEN ต้องยาว >= 32 ตัวและใช้เฉพาะ A-Z a-z 0-9 _ - (สร้างด้วย node hash-password.js)');
  process.exit(1);
}

function loadDotEnv(file) {
  if (!existsSync(file)) return;
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    if (!(key in process.env)) process.env[key] = val;
  }
}

const store = createStore({ repoRoot: REPO_ROOT, readRoots: READ_ROOTS, createRoots: CREATE_ROOTS, autocommit: GIT_AUTOCOMMIT });
const handleMcp = createMcpHandler({ store, author: MCP_AUTHOR });

// ---------- helpers ----------
const SECURITY_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' https://fonts.googleapis.com",
    'font-src https://fonts.gstatic.com',
    "img-src 'self' data:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cache-Control': 'no-store',
};

function send(res, status, body, type = 'application/json; charset=utf-8', extra = {}) {
  const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': type, ...extra });
  res.end(payload);
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'ไฟล์ใหญ่เกินไป');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { throw new HttpError(400, 'JSON ไม่ถูกต้อง'); }
}

function clientIp(req) {
  if (TRUST_PROXY) {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff) return xff.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

// ---------- auth ----------
async function verifyPassword(password) {
  const [, saltB64, hashB64] = VIEWER_PASS_HASH.split(':');
  if (!saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64url');
  const actual = await scryptP(String(password), Buffer.from(saltB64, 'base64url'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

function sign(data) { return crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url'); }

function makeSession() {
  const payload = Buffer.from(JSON.stringify({ u: VIEWER_USER, exp: Date.now() + SESSION_DAYS * 86400e3 })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

function readCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

function isAuthed(req) {
  const token = readCookie(req, COOKIE_NAME);
  if (!token) return false;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;
  const expected = sign(payload);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return data.u === VIEWER_USER && typeof data.exp === 'number' && data.exp > Date.now();
  } catch { return false; }
}

function sessionCookie(value, maxAgeSec) {
  return [
    `${COOKIE_NAME}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${maxAgeSec}`,
    ...(COOKIE_SECURE ? ['Secure'] : []),
  ].join('; ');
}

// rate limit (login + wrong MCP tokens): 5 failures / 15 min per IP → lock 15 min
const attempts = new Map();
const WINDOW_MS = 15 * 60e3;
function checkLocked(ip) {
  const a = attempts.get(ip);
  if (a && a.lockedUntil > Date.now()) throw new HttpError(429, 'ลองผิดหลายครั้งเกินไป กรุณารอ 15 นาที');
}
function recordFailure(ip) {
  const now = Date.now();
  let a = attempts.get(ip);
  if (!a || now - a.first > WINDOW_MS) a = { count: 0, first: now, lockedUntil: 0 };
  a.count += 1;
  if (a.count >= 5) a.lockedUntil = now + WINDOW_MS;
  attempts.set(ip, a);
}
setInterval(() => {
  const now = Date.now();
  for (const [ip, a] of attempts) if (now - a.first > WINDOW_MS && a.lockedUntil < now) attempts.delete(ip);
}, WINDOW_MS).unref();

function assertSameOrigin(req) {
  if (req.headers['x-requested-with'] !== 'docs-viewer') throw new HttpError(403, 'คำขอไม่ถูกต้อง');
  const origin = req.headers.origin;
  if (origin) {
    let host;
    try { host = new URL(origin).host; } catch { throw new HttpError(403, 'คำขอไม่ถูกต้อง'); }
    if (host !== req.headers.host) throw new HttpError(403, 'คำขอไม่ถูกต้อง');
  }
}

// ---------- static ----------
const STATIC = {
  '/': ['public/index.html', 'text/html; charset=utf-8', true],
  '/app.js': ['public/app.js', 'text/javascript; charset=utf-8', true],
  '/login': ['public/login.html', 'text/html; charset=utf-8', false],
  '/login.js': ['public/login.js', 'text/javascript; charset=utf-8', false],
  '/style.css': ['public/style.css', 'text/css; charset=utf-8', false],
  '/theme.js': ['public/theme.js', 'text/javascript; charset=utf-8', false],
  '/vendor/marked.js': ['node_modules/marked/lib/marked.umd.js', 'text/javascript; charset=utf-8', true],
  '/vendor/purify.js': ['node_modules/dompurify/dist/purify.min.js', 'text/javascript; charset=utf-8', true],
};

// ---------- MCP ----------
async function routeMcp(req, res, pathname) {
  const ip = clientIp(req);
  checkLocked(ip);
  const token = pathname.slice('/mcp/'.length);
  if (!MCP_TOKEN || !safeEqual(token, MCP_TOKEN)) {
    if (MCP_TOKEN) recordFailure(ip);
    throw new HttpError(404, 'ไม่พบหน้า'); // same answer whether MCP is off or the token is wrong
  }
  if (req.method !== 'POST') {
    // stateless server: no SSE stream (GET) and no sessions to end (DELETE)
    return send(res, 405, { jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null }, undefined, { Allow: 'POST' });
  }
  const body = await readJson(req);
  await handleMcp(req, res, body);
}

// ---------- routes ----------
async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const { pathname } = url;
  const method = req.method;

  if (pathname.startsWith('/mcp/')) return routeMcp(req, res, pathname);

  if (method === 'POST' && pathname === '/api/login') {
    assertSameOrigin(req);
    const ip = clientIp(req);
    checkLocked(ip);
    const { username, password } = await readJson(req);
    const userOk = safeEqual(username ?? '', VIEWER_USER);
    const passOk = await verifyPassword(password ?? '');
    if (!userOk || !passOk) {
      recordFailure(ip);
      throw new HttpError(401, 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
    }
    attempts.delete(ip);
    return send(res, 200, { ok: true }, undefined, { 'Set-Cookie': sessionCookie(makeSession(), SESSION_DAYS * 86400) });
  }

  if (method === 'POST' && pathname === '/api/logout') {
    assertSameOrigin(req);
    return send(res, 200, { ok: true }, undefined, { 'Set-Cookie': sessionCookie('', 0) });
  }

  if (method === 'GET' && STATIC[pathname]) {
    const [file, type, needsAuth] = STATIC[pathname];
    if (needsAuth && !isAuthed(req)) {
      if (pathname === '/') return send(res, 302, '', 'text/plain', { Location: '/login' });
      throw new HttpError(401, 'กรุณาเข้าสู่ระบบ');
    }
    if (pathname === '/login' && isAuthed(req)) return send(res, 302, '', 'text/plain', { Location: '/' });
    return send(res, 200, await fs.readFile(path.join(__dirname, file)), type);
  }

  if (!pathname.startsWith('/api/')) throw new HttpError(404, 'ไม่พบหน้า');
  if (!isAuthed(req)) throw new HttpError(401, 'กรุณาเข้าสู่ระบบ');

  if (method === 'GET' && pathname === '/api/files') {
    return send(res, 200, { files: await store.listFiles(), createRoots: CREATE_ROOTS, git: (await store.isGitRepo()) && GIT_AUTOCOMMIT });
  }

  if (method === 'GET' && pathname === '/api/file') {
    return send(res, 200, await store.readDoc(url.searchParams.get('path')));
  }

  if (method === 'PUT' && pathname === '/api/file') {
    assertSameOrigin(req);
    const body = await readJson(req);
    try {
      return send(res, 200, await store.writeDoc(body.path, body.content, { baseSha: body.baseSha, force: !!body.force, author: WEB_AUTHOR }));
    } catch (err) {
      if (err.status === 409 && err.currentSha) return send(res, 409, { error: err.message, currentSha: err.currentSha });
      throw err;
    }
  }

  if (method === 'POST' && pathname === '/api/file') {
    assertSameOrigin(req);
    const body = await readJson(req);
    return send(res, 201, await store.createDoc(body.path, body.content, { author: WEB_AUTHOR }));
  }

  if (method === 'GET' && pathname === '/api/git/log') {
    return send(res, 200, await store.gitLog(url.searchParams.get('path') || null, url.searchParams.get('limit')));
  }

  throw new HttpError(404, 'ไม่พบ endpoint');
}

const server = http.createServer(async (req, res) => {
  try {
    await handle(req, res);
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    if (status === 500) console.error('[error]', err);
    if (!res.headersSent) send(res, status, { error: status === 500 ? 'เกิดข้อผิดพลาดในเซิร์ฟเวอร์' : err.message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[docs-viewer] http://${HOST}:${PORT}  root=${REPO_ROOT}  autocommit=${GIT_AUTOCOMMIT}  mcp=${MCP_TOKEN ? 'on' : 'off'}`);
});

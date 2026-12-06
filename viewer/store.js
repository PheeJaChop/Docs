// Doc store — every file read/write goes through here, shared by the web API (server.js) and MCP (mcp.js).
// Path-safety and git rules: .claude/skills/security/SKILL.md §3–4

import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileP = promisify(execFile);

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export const MAX_FILE_BYTES = 1024 * 1024;
const NEW_NAME_RE = /^[A-Za-z0-9฀-๿._\- /]+\.md$/;

export function sha256(s) { return crypto.createHash('sha256').update(s).digest('hex'); }

export function createStore({ repoRoot, readRoots, createRoots, autocommit }) {
  // ---------- path safety ----------
  function resolveDocPath(rel, roots) {
    if (typeof rel !== 'string' || !rel || rel.length > 300) throw new HttpError(400, 'path ไม่ถูกต้อง');
    if (rel.includes('\0') || rel.includes('\\') || path.isAbsolute(rel) || /^[A-Za-z]:/.test(rel)) throw new HttpError(400, 'path ไม่ถูกต้อง');
    const parts = rel.split('/');
    if (parts.some((p) => p === '' || p === '.' || p === '..')) throw new HttpError(400, 'path ไม่ถูกต้อง');
    if (!rel.toLowerCase().endsWith('.md')) throw new HttpError(400, 'รองรับเฉพาะไฟล์ .md');
    const root = roots.find((r) => rel.startsWith(r + '/'));
    if (!root) throw new HttpError(403, 'ไม่อนุญาตให้เข้าถึง path นี้');
    const rootAbs = path.resolve(repoRoot, root);
    const abs = path.resolve(repoRoot, rel);
    if (!abs.startsWith(rootAbs + path.sep)) throw new HttpError(403, 'ไม่อนุญาตให้เข้าถึง path นี้');
    return { abs, rootAbs, rel, root };
  }

  async function assertRealInside(target, rootAbs) {
    const realRoot = await fs.realpath(rootAbs);
    const realTarget = await fs.realpath(target);
    if (realTarget !== realRoot && !realTarget.startsWith(realRoot + path.sep)) throw new HttpError(403, 'ไม่อนุญาตให้เข้าถึง path นี้');
  }

  async function openExisting(rel) {
    const p = resolveDocPath(rel, readRoots);
    try { await assertRealInside(p.abs, p.rootAbs); }
    catch (e) { if (e.code === 'ENOENT') throw new HttpError(404, 'ไม่พบไฟล์'); throw e; }
    return p;
  }

  // ---------- git ----------
  // git reads GIT_AUTHOR_* / GIT_COMMITTER_* from the environment and they beat `-c user.name`,
  // so strip any inherited ones (our .env uses GIT_AUTHOR_NAME too) and set them per commit.
  const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_(AUTHOR|COMMITTER)_/.test(k)));
  async function git(args, extraEnv = {}) {
    const { stdout } = await execFileP('git', args, {
      cwd: repoRoot, maxBuffer: 8 * 1024 * 1024, windowsHide: true, env: { ...baseEnv, ...extraEnv },
    });
    return stdout;
  }

  let gitEnabled = null;
  async function isGitRepo() {
    if (gitEnabled !== null) return gitEnabled;
    try { gitEnabled = (await git(['rev-parse', '--is-inside-work-tree'])).trim() === 'true'; }
    catch { gitEnabled = false; }
    return gitEnabled;
  }

  // serialize writes+commits so two clients (web + agents) never race on the git index
  let queue = Promise.resolve();
  function serialized(fn) {
    const run = queue.then(fn, fn);
    queue = run.catch(() => {});
    return run;
  }

  async function commitFile(rel, action, author) {
    if (!autocommit || !(await isGitRepo())) return null;
    try {
      await git(['add', '--', rel]);
      await git(['commit', '--no-verify', '-m', `docs: ${action} ${rel} via ${author.via}`, '--', rel], {
        GIT_AUTHOR_NAME: author.name, GIT_AUTHOR_EMAIL: author.email,
        GIT_COMMITTER_NAME: author.name, GIT_COMMITTER_EMAIL: author.email,
      });
      return (await git(['rev-parse', '--short', 'HEAD'])).trim();
    } catch (err) {
      console.error('[git] commit failed:', err.stderr || err.message);
      return null;
    }
  }

  // ---------- operations ----------
  async function listFiles() {
    const out = [];
    async function walk(dirAbs, relBase, depth) {
      if (depth > 8) return;
      let entries;
      try { entries = await fs.readdir(dirAbs, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (e.isSymbolicLink() || e.name === 'node_modules' || e.name === '.git') continue;
        const rel = `${relBase}/${e.name}`;
        if (e.isDirectory()) await walk(path.join(dirAbs, e.name), rel, depth + 1);
        else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) out.push(rel);
      }
    }
    for (const root of readRoots) await walk(path.resolve(repoRoot, root), root, 0);
    return out.sort((a, b) => a.localeCompare(b));
  }

  async function readDoc(rel) {
    const p = await openExisting(rel);
    const content = await fs.readFile(p.abs, 'utf8');
    return { path: p.rel, content, sha: sha256(content) };
  }

  function writeDoc(rel, content, { baseSha, force = false, author }) {
    return serialized(async () => {
      if (typeof content !== 'string') throw new HttpError(400, 'ไม่มีเนื้อหา');
      if (Buffer.byteLength(content) > MAX_FILE_BYTES) throw new HttpError(413, 'ไฟล์ใหญ่เกิน 1 MB');
      const p = await openExisting(rel);
      const current = await fs.readFile(p.abs, 'utf8');
      const currentSha = sha256(current);
      if (!force && baseSha !== currentSha) {
        const err = new HttpError(409, 'ไฟล์ถูกแก้จากที่อื่นหลังจากคุณเปิด');
        err.currentSha = currentSha;
        throw err;
      }
      if (current === content) return { path: p.rel, sha: currentSha, commit: null, unchanged: true };
      await fs.writeFile(p.abs, content, 'utf8');
      const commit = await commitFile(p.rel, 'edit', author);
      return { path: p.rel, sha: sha256(content), commit };
    });
  }

  function createDoc(rel, content, { author }) {
    return serialized(async () => {
      const p = resolveDocPath(rel, createRoots);
      const sub = p.rel.slice(p.root.length + 1);
      if (!NEW_NAME_RE.test(sub) || sub.split('/').some((s) => s.startsWith('.') || s.trim() !== s)) {
        throw new HttpError(400, 'ชื่อไฟล์ใช้ได้เฉพาะ ก-ฮ a-z 0-9 . _ - / และต้องลงท้าย .md');
      }
      const body = typeof content === 'string' ? content : `# ${path.basename(sub, '.md')}\n`;
      if (Buffer.byteLength(body) > MAX_FILE_BYTES) throw new HttpError(413, 'ไฟล์ใหญ่เกิน 1 MB');
      await fs.mkdir(path.dirname(p.abs), { recursive: true });
      await assertRealInside(path.dirname(p.abs), p.rootAbs);
      try { await fs.writeFile(p.abs, body, { encoding: 'utf8', flag: 'wx' }); }
      catch (e) { if (e.code === 'EEXIST') throw new HttpError(409, 'มีไฟล์ชื่อนี้อยู่แล้ว'); throw e; }
      const commit = await commitFile(p.rel, 'create', author);
      return { path: p.rel, sha: sha256(body), commit };
    });
  }

  async function searchDocs(query, limit = 50) {
    const q = String(query || '').toLowerCase();
    if (!q) throw new HttpError(400, 'ต้องระบุคำค้น');
    const hits = [];
    for (const rel of await listFiles()) {
      const { content } = await readDoc(rel);
      const lines = content.split('\n');
      for (let i = 0; i < lines.length && hits.length < limit; i++) {
        if (lines[i].toLowerCase().includes(q)) hits.push({ path: rel, line: i + 1, text: lines[i].trim().slice(0, 240) });
      }
      if (hits.length >= limit) break;
    }
    return hits;
  }

  async function gitLog(rel, limit = 200) {
    if (!(await isGitRepo())) return { enabled: false, lines: [] };
    const safeRel = rel ? resolveDocPath(rel, readRoots).rel : null;
    const n = Math.min(Math.max(Number(limit) || 200, 1), 1000);
    const args = ['log', '--graph', '--date=short', `-n${n}`, '--pretty=format:%x1f%h%x1f%an%x1f%ad%x1f%s%x1f%D'];
    if (safeRel) args.push('--', safeRel); else args.splice(1, 0, '--all');
    let stdout = '';
    try { stdout = await git(args); } catch { return { enabled: true, lines: [] }; } // e.g. no commits yet
    const lines = stdout.split('\n').filter(Boolean).map((line) => {
      const i = line.indexOf('\x1f');
      if (i === -1) return { graph: line };
      const [hash, author, date, subject, refs] = line.slice(i + 1).split('\x1f');
      return { graph: line.slice(0, i), hash, author, date, subject, refs };
    });
    return { enabled: true, lines };
  }

  return { listFiles, readDoc, writeDoc, createDoc, searchDocs, gitLog, isGitRepo, readRoots, createRoots };
}

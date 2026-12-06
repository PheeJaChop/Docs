/* global marked, DOMPurify */
'use strict';

const $ = (id) => document.getElementById(id);
const els = {
  layout: $('layout'), sidebar: $('sidebar'), tree: $('tree'), view: $('view'), toc: $('toc'),
  editor: $('editor'), source: $('source'), preview: $('preview'), editTabs: $('edit-tabs'),
  crumb: $('crumb'), status: $('status'), toast: $('toast'),
  editBtn: $('edit-btn'), saveBtn: $('save-btn'), doneBtn: $('done-btn'),
  gitBtn: $('git-btn'), themeBtn: $('theme-btn'), logoutBtn: $('logout-btn'), menuBtn: $('menu-btn'),
  newBtn: $('new-btn'), newDialog: $('new-dialog'), newForm: $('new-form'), newName: $('new-name'),
  newError: $('new-error'), newCancel: $('new-cancel'),
  gitDialog: $('git-dialog'), gitBody: $('git-body'), gitFileOnly: $('git-file-only'), gitClose: $('git-close'),
};

const state = { files: [], current: null, editing: false, dirty: false, saving: false, gitEnabled: false };

marked.setOptions({ gfm: true, breaks: false });

// ---------- api ----------
async function api(method, url, body) {
  const opts = { method, headers: { 'X-Requested-With': 'docs-viewer' } };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(url, opts);
  if (res.status === 401 && url !== '/api/login') {
    location.href = '/login' + location.hash;
    throw new Error('กรุณาเข้าสู่ระบบ');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `ผิดพลาด (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

// ---------- ui helpers ----------
let toastTimer;
function toast(msg, isErr = false) {
  els.toast.textContent = msg;
  els.toast.classList.toggle('err', isErr);
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { els.toast.hidden = true; }, isErr ? 5000 : 2500);
}

function setStatus(text, dirty = false) {
  els.status.textContent = text;
  els.status.classList.toggle('dirty', dirty);
}

function slugify(text, used) {
  let base = text.toLowerCase().trim().replace(/[^\p{L}\p{N}\p{M}\s-]/gu, '').replace(/\s+/g, '-') || 'section';
  let slug = base, i = 1;
  while (used.has(slug)) slug = `${base}-${i++}`;
  used.add(slug);
  return slug;
}

function resolveRel(href) {
  // resolve a relative link against the current file's directory
  const base = 'http://x/' + (state.current ? state.current.path : '');
  const u = new URL(href, base);
  return { path: decodeURIComponent(u.pathname.slice(1)), hash: decodeURIComponent(u.hash.slice(1)) };
}

function renderMarkdown(md, target, withToc) {
  const html = DOMPurify.sanitize(marked.parse(md), { USE_PROFILES: { html: true } });
  target.innerHTML = html;

  // wrap tables for horizontal scroll
  target.querySelectorAll('table').forEach((t) => {
    const wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    t.parentNode.insertBefore(wrap, t);
    wrap.appendChild(t);
  });

  // heading ids
  const used = new Set();
  const heads = [];
  target.querySelectorAll('h1, h2, h3, h4').forEach((h) => {
    h.id = slugify(h.textContent, used);
    if (h.tagName === 'H2' || h.tagName === 'H3') heads.push(h);
  });

  // links
  target.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href');
    if (/^[a-z]+:/i.test(href)) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  });

  if (withToc) renderToc(heads);
}

function renderToc(heads) {
  els.toc.replaceChildren();
  if (heads.length < 2) return;
  const title = document.createElement('div');
  title.className = 'toc-title';
  title.textContent = 'ในหน้านี้';
  els.toc.appendChild(title);
  for (const h of heads) {
    const a = document.createElement('a');
    a.href = '#' + h.id;
    a.textContent = h.textContent;
    a.className = h.tagName === 'H3' ? 'lvl-3' : 'lvl-2';
    a.addEventListener('click', (e) => { e.preventDefault(); h.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    els.toc.appendChild(a);
  }
}

function handleContentClick(e) {
  const a = e.target.closest('a[href]');
  if (!a) return;
  const href = a.getAttribute('href');
  if (/^[a-z]+:/i.test(href)) return; // external
  e.preventDefault();
  if (href.startsWith('#')) {
    const el = document.getElementById(decodeURIComponent(href.slice(1)));
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  const { path, hash } = resolveRel(href);
  if (path.toLowerCase().endsWith('.md')) navigate(path, hash);
}

// ---------- file tree ----------
function groupOf(p) { return p.startsWith('.claude/skills/') ? 'skills' : p.split('/')[0]; }

function renderTree() {
  els.tree.replaceChildren();
  const groups = new Map();
  for (const f of state.files) {
    const g = groupOf(f);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(f);
  }
  if (!state.files.length) {
    const p = document.createElement('div');
    p.className = 'empty';
    p.textContent = 'ยังไม่มีไฟล์ .md';
    els.tree.appendChild(p);
    return;
  }
  const order = (g) => (g === 'docs' ? 0 : g === 'skills' ? 1 : 2);
  for (const [g, files] of [...groups].sort((a, b) => order(a[0]) - order(b[0]))) {
    const label = document.createElement('div');
    label.className = 'group-label';
    label.textContent = g;
    els.tree.appendChild(label);
    const prefix = g === 'skills' ? '.claude/skills/' : g + '/';
    for (const f of files) {
      const a = document.createElement('a');
      a.className = 'file-link';
      a.href = '#/' + encodeURI(f);
      a.dataset.path = f;
      const rest = f.slice(prefix.length);
      const slash = rest.lastIndexOf('/');
      if (slash >= 0) {
        const dir = document.createElement('span');
        dir.className = 'dir';
        dir.textContent = rest.slice(0, slash + 1);
        a.appendChild(dir);
      }
      a.appendChild(document.createTextNode(rest.slice(slash + 1)));
      a.title = f;
      els.tree.appendChild(a);
    }
  }
  markActive();
}

function markActive() {
  const cur = state.current && state.current.path;
  els.tree.querySelectorAll('.file-link').forEach((a) => a.classList.toggle('active', a.dataset.path === cur));
}

// ---------- navigation ----------
function navigate(path, hash) {
  const target = '#/' + encodeURI(path);
  if (location.hash !== target) {
    pendingAnchor = hash || '';
    location.hash = target;
  } else if (hash) {
    const el = document.getElementById(hash);
    if (el) el.scrollIntoView({ block: 'start' });
  }
}

let pendingAnchor = '';
let routeToken = 0;
async function route() {
  let path = decodeURI(location.hash.replace(/^#\/?/, ''));
  if (!path) {
    path = state.files.includes('docs/intent.md') ? 'docs/intent.md' : state.files[0];
    if (!path) { els.view.innerHTML = '<div class="empty">ยังไม่มีไฟล์ — กด “＋ ไฟล์ใหม่”</div>'; return; }
    history.replaceState(null, '', '#/' + encodeURI(path));
  }
  if (state.current && state.current.path === path) return;
  if (state.dirty && !confirm('มีการแก้ที่ยังไม่บันทึก — ออกจากไฟล์นี้เลยไหม?')) {
    history.replaceState(null, '', '#/' + encodeURI(state.current.path));
    return;
  }
  const token = ++routeToken;
  exitEdit(true);
  els.sidebar.classList.remove('open');
  try {
    const data = await api('GET', '/api/file?path=' + encodeURIComponent(path));
    if (token !== routeToken) return;
    state.current = data;
    els.crumb.textContent = data.path;
    document.title = data.path.split('/').pop() + ' · Docs';
    els.editBtn.disabled = false;
    renderMarkdown(data.content, els.view, true);
    markActive();
    setStatus('');
    const anchor = pendingAnchor;
    pendingAnchor = '';
    if (anchor) { const el = document.getElementById(anchor); if (el) el.scrollIntoView({ block: 'start' }); }
    else window.scrollTo(0, 0);
  } catch (err) {
    if (token !== routeToken) return;
    state.current = null;
    els.editBtn.disabled = true;
    els.crumb.textContent = path;
    els.toc.replaceChildren();
    const div = document.createElement('div');
    div.className = 'empty';
    div.textContent = err.status === 404 ? 'ไม่พบไฟล์นี้' : err.message;
    els.view.replaceChildren(div);
  }
}

// ---------- edit ----------
function enterEdit() {
  if (!state.current) return;
  state.editing = true;
  els.source.value = state.current.content;
  renderMarkdown(state.current.content, els.preview, false);
  els.view.hidden = true;
  els.editor.hidden = false;
  els.editTabs.hidden = false;
  els.layout.classList.add('editing');
  els.editBtn.hidden = true;
  els.saveBtn.hidden = false;
  els.doneBtn.hidden = false;
  els.source.focus();
  setDirty(false);
}

function exitEdit(force = false) {
  if (!state.editing) return true;
  if (!force && state.dirty && !confirm('มีการแก้ที่ยังไม่บันทึก — ทิ้งการแก้ไขไหม?')) return false;
  state.editing = false;
  els.view.hidden = false;
  els.editor.hidden = true;
  els.editTabs.hidden = true;
  els.layout.classList.remove('editing');
  els.editBtn.hidden = false;
  els.saveBtn.hidden = true;
  els.doneBtn.hidden = true;
  if (state.current) renderMarkdown(state.current.content, els.view, true);
  setDirty(false);
  setStatus('');
  return true;
}

function setDirty(d) {
  state.dirty = d;
  if (d) setStatus('ยังไม่บันทึก', true);
}

let previewTimer;
els.source.addEventListener('input', () => {
  setDirty(els.source.value !== state.current.content);
  if (!state.dirty) setStatus('');
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => renderMarkdown(els.source.value, els.preview, false), 150);
});

els.source.addEventListener('keydown', (e) => {
  if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    els.source.setRangeText('  ', els.source.selectionStart, els.source.selectionEnd, 'end');
    els.source.dispatchEvent(new Event('input'));
  }
});

async function save(force = false) {
  if (!state.editing || state.saving || !state.current) return;
  if (!state.dirty && !force) { setStatus('ไม่มีอะไรเปลี่ยน'); return; }
  state.saving = true;
  els.saveBtn.disabled = true;
  setStatus('กำลังบันทึก…');
  const content = els.source.value;
  try {
    const data = await api('PUT', '/api/file', { path: state.current.path, content, baseSha: state.current.sha, force });
    state.current = { ...state.current, content, sha: data.sha };
    setDirty(false);
    setStatus(data.commit ? `บันทึกแล้ว · commit ${data.commit}` : 'บันทึกแล้ว');
    toast(data.commit ? `บันทึกแล้ว · commit ${data.commit}` : 'บันทึกแล้ว');
  } catch (err) {
    if (err.status === 409) {
      setStatus('ไฟล์ถูกแก้จากที่อื่น', true);
      const overwrite = confirm('ไฟล์นี้ถูกแก้จากที่อื่นหลังจากคุณเปิด\n\nOK = เขียนทับด้วยเวอร์ชันของคุณ\nCancel = ไม่บันทึก (คัดลอกงานของคุณเก็บไว้ก่อน แล้วโหลดใหม่)');
      if (overwrite) { state.saving = false; els.saveBtn.disabled = false; return save(true); }
    } else {
      setStatus('บันทึกไม่สำเร็จ', true);
      toast(err.message, true);
    }
  } finally {
    state.saving = false;
    els.saveBtn.disabled = false;
  }
}

els.editTabs.addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]');
  if (!b) return;
  els.editor.dataset.tab = b.dataset.tab;
  els.editTabs.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
});

// ---------- new file ----------
els.newBtn.addEventListener('click', () => {
  els.newError.textContent = '';
  els.newName.value = '';
  els.newDialog.showModal();
});
els.newCancel.addEventListener('click', () => els.newDialog.close());
els.newForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  let name = els.newName.value.trim().replace(/^\/+/, '').replace(/^docs\//, '');
  if (!name.toLowerCase().endsWith('.md')) name += '.md';
  const path = 'docs/' + name;
  try {
    await api('POST', '/api/file', { path });
    els.newDialog.close();
    await loadFiles();
    navigate(path);
    toast('สร้างไฟล์แล้ว');
  } catch (err) {
    els.newError.textContent = err.message;
  }
});

// ---------- git graph ----------
function renderGraphCell(graph) {
  const span = document.createElement('span');
  span.className = 'git-graph';
  for (let i = 0; i < graph.length; i++) {
    const ch = graph[i];
    if (ch === ' ') { span.appendChild(document.createTextNode(' ')); continue; }
    const s = document.createElement('span');
    s.className = 'lane-' + (Math.floor(i / 2) % 6);
    s.textContent = ch === '*' ? '●' : ch;
    span.appendChild(s);
  }
  return span;
}

async function loadGit() {
  els.gitBody.replaceChildren();
  const loading = document.createElement('div');
  loading.className = 'empty';
  loading.textContent = 'กำลังโหลด…';
  els.gitBody.appendChild(loading);
  const fileOnly = els.gitFileOnly.checked && state.current;
  try {
    const data = await api('GET', '/api/git/log' + (fileOnly ? '?path=' + encodeURIComponent(state.current.path) : ''));
    els.gitBody.replaceChildren();
    if (!data.enabled) { loading.textContent = 'โฟลเดอร์นี้ไม่ได้เป็น git repo'; els.gitBody.appendChild(loading); return; }
    if (!data.lines.length) { loading.textContent = 'ยังไม่มี commit'; els.gitBody.appendChild(loading); return; }
    for (const l of data.lines) {
      const row = document.createElement('div');
      row.className = 'git-row';
      row.appendChild(renderGraphCell(l.graph));
      const meta = document.createElement('span');
      meta.className = 'git-meta';
      if (l.hash) {
        meta.appendChild(Object.assign(document.createElement('span'), { className: 'git-hash', textContent: l.hash }));
        if (l.refs) for (const r of l.refs.split(',').map((x) => x.trim()).filter(Boolean)) {
          meta.appendChild(Object.assign(document.createElement('span'), { className: 'git-ref', textContent: r }));
        }
        meta.appendChild(Object.assign(document.createElement('span'), { className: 'git-subject', textContent: l.subject }));
        meta.appendChild(Object.assign(document.createElement('span'), { className: 'git-author', textContent: l.author }));
        meta.appendChild(Object.assign(document.createElement('span'), { className: 'git-date', textContent: l.date }));
      }
      row.appendChild(meta);
      els.gitBody.appendChild(row);
    }
  } catch (err) {
    loading.textContent = err.message;
    els.gitBody.replaceChildren(loading);
  }
}

els.gitBtn.addEventListener('click', () => {
  els.gitFileOnly.disabled = !state.current;
  els.gitDialog.showModal();
  loadGit();
});
els.gitFileOnly.addEventListener('change', loadGit);
els.gitClose.addEventListener('click', () => els.gitDialog.close());

// ---------- misc wiring ----------
els.editBtn.addEventListener('click', enterEdit);
els.saveBtn.addEventListener('click', () => save());
els.doneBtn.addEventListener('click', () => exitEdit());
els.themeBtn.addEventListener('click', () => window.dvToggleTheme());
els.menuBtn.addEventListener('click', () => els.sidebar.classList.toggle('open'));
els.view.addEventListener('click', handleContentClick);
els.preview.addEventListener('click', (e) => { if (e.target.closest('a[href]')) e.preventDefault(); });
els.logoutBtn.addEventListener('click', async () => {
  if (state.dirty && !confirm('มีการแก้ที่ยังไม่บันทึก — ออกจากระบบเลยไหม?')) return;
  state.dirty = false;
  await api('POST', '/api/logout').catch(() => {});
  location.href = '/login';
});

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    if (state.editing) { e.preventDefault(); save(); }
  } else if (e.key === 'Escape' && state.editing && !els.newDialog.open && !els.gitDialog.open) {
    exitEdit();
  }
});

window.addEventListener('beforeunload', (e) => {
  if (state.dirty) { e.preventDefault(); e.returnValue = ''; }
});
window.addEventListener('hashchange', route);

async function loadFiles() {
  const data = await api('GET', '/api/files');
  state.files = data.files;
  state.gitEnabled = data.git;
  renderTree();
}

(async function init() {
  try {
    await loadFiles();
    await route();
  } catch (err) {
    els.view.innerHTML = '';
    const div = document.createElement('div');
    div.className = 'empty';
    div.textContent = err.message;
    els.view.appendChild(div);
  }
})();

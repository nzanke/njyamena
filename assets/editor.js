import { renderPost, plainText, esc, fmtDate } from './template.js?v=20261216201210';

const $ = id => document.getElementById(id);
const API = 'https://api.github.com';
let site = { title: 'ンジャメナ備忘録', description: '', url: 'https://nzanke.github.io/njyamena/', owner: 'nzanke', repo: 'njyamena', branch: 'main' };
let O, R, B, RAW;
let token = localStorage.getItem('njy-token') || '';
let posts = [];
let drafts = [];
let cur = null;               // { id, isNew, oldImages:Set<repo path> }
const pending = new Map();    // blob URL -> { blob, ext }
let dirty = false;
let savedRange = null;
const body = $('fBody');

/* ---------- GitHub ---------- */
async function gh(path, opt = {}) {
  const r = await fetch(API + path, {
    ...opt,
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', ...(opt.headers || {}) },
    cache: 'no-store'
  });
  if (!r.ok) {
    const t = await r.text();
    const e = new Error(r.status + ' ' + t.slice(0, 200)); e.status = r.status; throw e;
  }
  return r.status === 204 ? null : r.json();
}
async function readText(path) {
  const r = await fetch(`${API}/repos/${O}/${R}/contents/${path}?ref=${B}&t=${Date.now()}`, {
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github.raw' }, cache: 'no-store'
  });
  if (r.status === 404) return null;
  if (!r.ok) { const e = new Error(r.status + ' ' + (await r.text()).slice(0, 200)); e.status = r.status; throw e; }
  return r.text();
}
async function readJSON(path, def) {
  const t = await readText(path);
  return t == null ? def : JSON.parse(t);
}
// files: [{path, content}] / [{path, base64}] / [{path, delete:true}] をまとめて1回のコミットにする
async function commit(files, message) {
  const ref = await gh(`/repos/${O}/${R}/git/ref/heads/${B}`);
  const head = ref.object.sha;
  const c = await gh(`/repos/${O}/${R}/git/commits/${head}`);
  const tree = [];
  for (const f of files) {
    if (f.delete) tree.push({ path: f.path, mode: '100644', type: 'blob', sha: null });
    else if (f.base64 != null) {
      const b = await gh(`/repos/${O}/${R}/git/blobs`, { method: 'POST', body: JSON.stringify({ content: f.base64, encoding: 'base64' }) });
      tree.push({ path: f.path, mode: '100644', type: 'blob', sha: b.sha });
    } else tree.push({ path: f.path, mode: '100644', type: 'blob', content: f.content });
  }
  const t = await gh(`/repos/${O}/${R}/git/trees`, { method: 'POST', body: JSON.stringify({ base_tree: c.tree.sha, tree }) });
  const nc = await gh(`/repos/${O}/${R}/git/commits`, { method: 'POST', body: JSON.stringify({ message, tree: t.sha, parents: [head] }) });
  await gh(`/repos/${O}/${R}/git/refs/heads/${B}`, { method: 'PATCH', body: JSON.stringify({ sha: nc.sha }) });
}
const blobToB64 = blob => new Promise((res, rej) => {
  const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(blob);
});

/* ---------- 画面切り替え ---------- */
function show(name) {
  for (const v of ['login', 'list', 'edit', 'settings']) $('v-' + v).hidden = v !== name;
  $('nav').hidden = name === 'login';
  document.querySelectorAll('#nav button').forEach(b => b.setAttribute('aria-current', b.dataset.go === name || (name === 'edit' && cur?.isNew && b.dataset.go === 'new')));
}
function msg(id, text, err = false) { const el = $(id); el.innerHTML = text; el.classList.toggle('err', err); }
function errText(e) {
  if (e.status === 401) return '鍵が正しくないか、期限切れです。設定から鍵を外して入れ直してください。';
  if (e.status === 403 || e.status === 404) return '鍵にこのリポジトリへの書き込み権限がありません（Contents: Read and write が必要です）。';
  return 'うまくいきませんでした：' + esc(e.message);
}

$('nav').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  location.hash = b.dataset.go === 'new' ? '#new' : '#' + b.dataset.go;
});
window.addEventListener('hashchange', route);
window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

let lastHash = location.hash;
async function route() {
  if (!token) { show('login'); return; }
  if (dirty && !confirm('保存していない変更があります。移動しますか？')) { history.replaceState(null, '', lastHash || '#list'); return; }
  dirty = false;
  lastHash = location.hash;
  const h = location.hash.slice(1);
  if (h === 'new') return openPost(null);
  if (h.startsWith('edit/')) return openPost(decodeURIComponent(h.slice(5)));
  if (h.startsWith('draft/')) return openPost(decodeURIComponent(h.slice(6)), true);
  if (h === 'settings') return openSettings();
  return openList();
}

/* ---------- 鍵 ---------- */
$('loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  token = $('token').value.trim();
  msg('loginMsg', '鍵を確かめています…');
  try {
    await gh(`/repos/${O}/${R}`);
    localStorage.setItem('njy-token', token);
    $('token').value = '';
    msg('loginMsg', '');
    route();
  } catch (err) {
    token = '';
    msg('loginMsg', err.status === 401 ? '鍵が正しくありません。' : '鍵でリポジトリを開けませんでした。対象リポジトリの指定を確かめてください。', true);
  }
});
$('btnLogout').addEventListener('click', () => {
  if (!confirm('このブラウザから鍵を外しますか？')) return;
  localStorage.removeItem('njy-token'); token = ''; show('login');
});

/* ---------- 一覧 ---------- */
async function loadPosts() {
  posts = await readJSON('data/posts.json', []);
  $('catList').innerHTML = [...new Set(posts.map(p => p.category))].map(c => `<option value="${esc(c)}">`).join('');
}
async function openList() {
  show('list');
  $('edList').innerHTML = '<li class="empty">読み込んでいます…</li>';
  try {
    await loadPosts();
    const list = [...posts].sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id));
    drafts = await readJSON('data/drafts.json', []);
    const dl = drafts.map(d => `<li class="draft"><a href="#draft/${encodeURIComponent(d.id)}"><time>${fmtDate((d.updated || '').slice(0, 10))}</time><span class="t">${esc(d.title || '（無題）')}</span><span class="cat">${posts.some(p => p.id === d.id) ? '公開中の記事の下書き' : '下書き'}</span></a></li>`).join('');
    $('edList').innerHTML = dl + (list.length
      ? list.map(p => `<li><a href="#edit/${encodeURIComponent(p.id)}"><time>${fmtDate(p.date)}</time><span class="t">${esc(p.title)}</span><span class="cat">${esc(p.category)}</span></a></li>`).join('')
      : (dl ? '' : '<li class="empty">まだ記事はありません。「新しい記事」から書けます。</li>'));
  } catch (e) { $('edList').innerHTML = `<li class="empty">${errText(e)}</li>`; }
}

/* ---------- 記事を開く ---------- */
const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
function newId() {
  const d = new Date(), z = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`;
}
function imagePaths(html) {
  return new Set([...String(html).matchAll(/src="\.\.\/(images\/[^"]+)"/g)].map(m => m[1]));
}
function setBody(html) {
  body.innerHTML = String(html || '').replaceAll('src="../images/', `src="${RAW}images/`);
  prepFigures();
  if (!body.lastElementChild || body.lastElementChild.nodeName !== 'P') body.appendChild(newP());
}
function updateButtons() {
  $('btnDelete').hidden = $('btnView').hidden = !cur?.published;
  $('btnDiscard').hidden = !cur?.hasDraft;
}
async function openPost(id, asDraft = false) {
  show('edit');
  msg('editMsg', '');
  pending.forEach((_, u) => URL.revokeObjectURL(u)); pending.clear();
  $('fTitle').value = ''; $('fDate').value = today(); $('fCat').value = ''; body.innerHTML = '';
  try { if (!posts.length) await loadPosts(); } catch (e) { msg('editMsg', errText(e), true); }
  if (!id) {
    cur = { id: null, isNew: true, published: false, hasDraft: false, oldImages: new Set() };
    setBody('');
  } else {
    msg('editMsg', '読み込んでいます…');
    try {
      await loadPosts();
      const meta = posts.find(p => p.id === id);
      drafts = await readJSON('data/drafts.json', []);
      const hasDraft = drafts.some(d => d.id === id);
      let pubBody = '';
      if (meta) {
        const html = await readText(`posts/${id}.html`);
        if (html != null) pubBody = new DOMParser().parseFromString(html, 'text/html').getElementById('body')?.innerHTML.trim() || '';
      }
      if (!meta && !hasDraft) { msg('editMsg', 'この記事は見つかりませんでした。', true); return; }
      cur = { id, isNew: !meta, published: !!meta, hasDraft, oldImages: imagePaths(pubBody) };
      let src = meta ? { ...meta, body: pubBody } : null;
      if (hasDraft && (asDraft || !meta || confirm('この記事には保存した下書きがあります。下書きを開きますか？（キャンセルで公開中の内容を開きます）'))) {
        const d = await readJSON(`drafts/${id}.json`, null);
        if (d) { src = d; history.replaceState(null, '', '#draft/' + encodeURIComponent(id)); lastHash = location.hash; }
      }
      if (!src) { msg('editMsg', 'この記事は見つかりませんでした。', true); return; }
      $('fTitle').value = src.title || ''; $('fDate').value = src.date || today(); $('fCat').value = src.category || '';
      setBody(src.body);
      msg('editMsg', src === meta || src.body === pubBody && meta ? '' : '下書きを開いています。「公開する」を押すまでサイトには出ません。');
    } catch (e) { msg('editMsg', errText(e), true); return; }
  }
  updateButtons();
  offerDraft();
  dirty = false;
  if (cur.isNew) $('fTitle').focus();
}

/* ---------- 下書きの一時保存（このブラウザ内） ---------- */
const DRAFT = 'njy-draft';
let draftTimer;
function markDirty() {
  dirty = true;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    try {
      localStorage.setItem(DRAFT, JSON.stringify({ id: cur?.id || 'new', title: $('fTitle').value, date: $('fDate').value, cat: $('fCat').value, body: body.innerHTML, t: Date.now() }));
    } catch {}
  }, 800);
}
function offerDraft() {
  let d; try { d = JSON.parse(localStorage.getItem(DRAFT) || 'null'); } catch {}
  if (!d || d.id !== (cur.id || 'new')) return;
  if (d.body === body.innerHTML && d.title === $('fTitle').value) return;
  if (!confirm('公開していない書きかけが残っています。復元しますか？')) { localStorage.removeItem(DRAFT); return; }
  $('fTitle').value = d.title; $('fDate').value = d.date; $('fCat').value = d.cat;
  body.innerHTML = d.body;
  body.querySelectorAll('img[src^="blob:"]').forEach(img => img.closest('figure')?.remove());
  prepFigures();
  dirty = true;
}
['fTitle', 'fDate', 'fCat'].forEach(id => $(id).addEventListener('input', markDirty));
body.addEventListener('input', markDirty);

/* ---------- 本文の整形 ---------- */
const ALLOWED = new Set(['P', 'H2', 'H3', 'B', 'STRONG', 'I', 'EM', 'A', 'BLOCKQUOTE', 'FIGURE', 'FIGCAPTION', 'IMG', 'UL', 'OL', 'LI', 'BR', 'HR', 'RUBY', 'RT']);
const DROP = new Set(['SCRIPT', 'STYLE', 'META', 'LINK', 'TITLE', 'NOSCRIPT', 'IFRAME', 'OBJECT', 'BUTTON', 'INPUT', 'SVG', 'TEMPLATE', 'VIDEO', 'AUDIO']);
const BLOCKS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'DIV', 'BLOCKQUOTE', 'FIGURE', 'UL', 'OL', 'HR', 'SECTION', 'ARTICLE', 'TABLE', 'PRE']);
const hasBlock = n => [...n.children].some(c => BLOCKS.has(c.tagName));

function cleanInto(src, dst) {
  for (const n of [...src.childNodes]) {
    if (n.nodeType === 3) { dst.appendChild(document.createTextNode(n.nodeValue)); continue; }
    if (n.nodeType !== 1) continue;
    let tag = n.tagName;
    if (DROP.has(tag)) continue;
    if (tag === 'H1') tag = 'H2';
    if (/^H[4-6]$/.test(tag)) tag = 'H3';
    if (['DIV', 'SECTION', 'ARTICLE', 'PRE'].includes(tag)) {
      if (hasBlock(n)) { cleanInto(n, dst); continue; }
      tag = 'P';
    }
    if (!ALLOWED.has(tag)) { cleanInto(n, dst); continue; }
    const el = document.createElement(tag);
    if (tag === 'A') {
      const h = n.getAttribute('href') || '';
      if (!/^(https?:|mailto:|\.\.?\/|#)/i.test(h)) { cleanInto(n, dst); continue; }
      el.setAttribute('href', h);
    }
    if (tag === 'IMG') {
      const s = n.getAttribute('src') || n.getAttribute('data-src') || '';
      if (!s || s.startsWith('data:')) continue;
      el.setAttribute('src', s);
      el.setAttribute('alt', n.getAttribute('alt') || '');
      if (n.dataset?.pending) el.dataset.pending = '1';
      dst.appendChild(el);
      continue;
    }
    if (tag === 'FIGURE') {
      const cls = n.classList.contains('quote') || n.querySelector('blockquote') ? 'quote' : n.querySelector('img') ? 'img' : '';
      if (!cls) { cleanInto(n, dst); continue; }
      el.className = cls;
    }
    cleanInto(n, el);
    if (tag === 'FIGCAPTION' && !el.textContent.trim()) continue;
    dst.appendChild(el);
  }
}
// 最上位の文字・インライン要素を段落にまとめ、空の段落を消す
function normalizeTop(box) {
  const out = document.createElement('div');
  let p = null;
  for (const n of [...box.childNodes]) {
    const block = n.nodeType === 1 && ['P', 'H2', 'H3', 'BLOCKQUOTE', 'FIGURE', 'UL', 'OL', 'HR'].includes(n.tagName);
    if (block) { p = null; out.appendChild(n); continue; }
    if (n.nodeType === 1 && n.tagName === 'IMG') {
      p = null; const f = document.createElement('figure'); f.className = 'img'; f.appendChild(n); out.appendChild(f); continue;
    }
    if (n.nodeType === 1 && n.tagName === 'BR' && !p) continue;
    if (!p) { p = document.createElement('p'); out.appendChild(p); }
    p.appendChild(n);
  }
  out.querySelectorAll('p, h2, h3, li').forEach(el => {
    while (el.lastChild && el.lastChild.nodeName === 'BR') el.lastChild.remove();
    if (!el.textContent.trim() && !el.querySelector('img')) el.remove();
  });
  // 段落の中に紛れた画像は、段落の外に出す
  out.querySelectorAll('p img').forEach(img => {
    const pp = img.closest('p'); const f = document.createElement('figure'); f.className = 'img'; f.appendChild(img);
    pp.after(f); if (!pp.textContent.trim()) pp.remove();
  });
  return out;
}
function cleanHTML(htmlOrNode) {
  const src = typeof htmlOrNode === 'string' ? new DOMParser().parseFromString(htmlOrNode, 'text/html').body : htmlOrNode;
  const box = document.createElement('div');
  cleanInto(src, box);
  return normalizeTop(box);
}
function prepFigures(root = body) {
  root.querySelectorAll('figure').forEach(f => f.setAttribute('contenteditable', 'false'));
}
const newP = () => { const p = document.createElement('p'); p.appendChild(document.createElement('br')); return p; };

/* ---------- 貼り付け（noteからの移設も） ---------- */
body.addEventListener('paste', async e => {
  const cd = e.clipboardData;
  const files = [...(cd.files || [])].filter(f => f.type.startsWith('image/'));
  const html = cd.getData('text/html');
  if (files.length && !html) {
    e.preventDefault();
    for (const f of files) await addImageFromFile(f, '');
    return;
  }
  e.preventDefault();
  let box;
  if (html) box = cleanHTML(html);
  else {
    box = document.createElement('div');
    const text = cd.getData('text/plain');
    const paras = text.replace(/\r/g, '').split(/\n{2,}/);
    if (paras.length === 1 && !text.includes('\n')) { document.execCommand('insertText', false, text); return; }
    for (const para of paras) {
      if (!para.trim()) continue;
      const p = document.createElement('p');
      para.split('\n').forEach((line, i) => { if (i) p.appendChild(document.createElement('br')); p.appendChild(document.createTextNode(line)); });
      box.appendChild(p);
    }
  }
  document.execCommand('insertHTML', false, box.innerHTML);
  prepFigures();
  if (body.lastElementChild?.nodeName === 'FIGURE') body.appendChild(newP());
  markDirty();
});

/* ---------- 選択範囲の保持 ---------- */
document.addEventListener('selectionchange', () => {
  const s = getSelection();
  if (s.rangeCount && body.contains(s.anchorNode)) savedRange = s.getRangeAt(0).cloneRange();
});
function restoreRange() {
  body.focus();
  if (savedRange && body.contains(savedRange.startContainer)) {
    const s = getSelection(); s.removeAllRanges(); s.addRange(savedRange);
  }
}
function topBlock() {
  const s = getSelection();
  if (!s.rangeCount || !body.contains(s.anchorNode) && s.anchorNode !== body) return null;
  let n = s.anchorNode;
  if (n === body) return body.childNodes[Math.max(0, s.anchorOffset - 1)] || null;
  while (n && n.parentNode !== body) n = n.parentNode;
  return n;
}
function insertBlock(el) {
  restoreRange();
  const blk = topBlock();
  if (blk && blk.nodeName === 'P' && !blk.textContent.trim() && !blk.querySelector('img')) blk.replaceWith(el);
  else if (blk) blk.after(el);
  else body.appendChild(el);
  let next = el.nextElementSibling;
  if (!next || next.nodeName !== 'P') { next = newP(); el.after(next); }
  const r = document.createRange(); r.setStart(next, 0); r.collapse(true);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  markDirty();
}
function closestInBody(sel) {
  const s = getSelection();
  if (!s.rangeCount) return null;
  let n = s.anchorNode; if (n?.nodeType === 3) n = n.parentNode;
  const el = n?.closest?.(sel);
  return el && body.contains(el) ? el : null;
}

/* ---------- ダイアログ ---------- */
function dialog({ title, fields = [], primary = 'OK', extra = [] }) {
  return new Promise(resolve => {
    const dlg = $('dlg');
    $('dlgTitle').textContent = title;
    $('dlgFields').innerHTML = fields.map(f => {
      if (f.type === 'html') return f.html;
      const input = f.type === 'textarea'
        ? `<textarea name="${f.name}" placeholder="${esc(f.placeholder || '')}">${esc(f.value || '')}</textarea>`
        : `<input name="${f.name}" type="${f.type || 'text'}" value="${esc(f.value || '')}" placeholder="${esc(f.placeholder || '')}" autocomplete="off">`;
      return `<label>${esc(f.label)}${input}</label>`;
    }).join('');
    $('dlgActions').innerHTML =
      extra.map(x => `<button type="button" class="ed-btn ${x.cls || ''}" data-v="${x.value}">${esc(x.label)}</button>`).join('') +
      `<button type="button" class="ed-btn" data-v="">キャンセル</button><button type="submit" class="ed-btn primary" value="ok">${esc(primary)}</button>`;
    $('dlgActions').onclick = e => { const b = e.target.closest('button[data-v]'); if (b) dlg.close(b.dataset.v); };
    dlg.onclose = () => {
      const values = {};
      $('dlgFields').querySelectorAll('[name]').forEach(el => values[el.name] = el.value);
      resolve(dlg.returnValue ? { action: dlg.returnValue, values } : null);
    };
    dlg.returnValue = '';
    dlg.showModal();
    $('dlgFields').querySelector('input,textarea')?.focus();
  });
}

/* ---------- ツールバー ---------- */
$('toolbar').addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });
$('toolbar').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  const cmd = b.dataset.cmd;
  restoreRange();
  if (['h2', 'h3', 'p'].includes(cmd)) {
    const blk = topBlock();
    const to = blk && blk.nodeName.toLowerCase() === cmd ? 'p' : cmd;
    document.execCommand('formatBlock', false, '<' + to + '>');
  } else if (cmd === 'bold') document.execCommand('bold');
  else if (cmd === 'ul') document.execCommand('insertUnorderedList');
  else if (cmd === 'hr') insertBlock(document.createElement('hr'));
  else if (cmd === 'link') await editLink();
  else if (cmd === 'quote') await editQuote(null);
  else if (cmd === 'image') { $('filePick').value = ''; $('filePick').click(); }
  markDirty();
});

async function editLink() {
  const a = closestInBody('a');
  const s = getSelection();
  const collapsed = !s.rangeCount || s.getRangeAt(0).collapsed;
  const fields = [{ name: 'url', label: 'リンク先のURL', type: 'url', value: a?.getAttribute('href') || '', placeholder: 'https://' }];
  if (!a && collapsed) fields.push({ name: 'text', label: '表示する文字', value: '' });
  const r = await dialog({ title: a ? 'リンクを直す' : 'リンクを付ける', fields, primary: a ? '更新' : '付ける', extra: a ? [{ label: 'リンクを外す', value: 'unlink', cls: 'left' }] : [] });
  if (!r) return;
  restoreRange();
  if (r.action === 'unlink') { a.replaceWith(...a.childNodes); return; }
  const url = r.values.url.trim(); if (!url) return;
  if (a) a.setAttribute('href', url);
  else if (collapsed) {
    const text = (r.values.text || '').trim() || url;
    document.execCommand('insertHTML', false, `<a href="${esc(url)}">${esc(text)}</a>`);
  } else document.execCommand('createLink', false, url);
}

function buildQuote({ text, src, url }) {
  const f = document.createElement('figure'); f.className = 'quote';
  const bq = document.createElement('blockquote');
  for (const para of text.replace(/\r/g, '').split(/\n+/)) {
    if (!para.trim()) continue;
    const p = document.createElement('p'); p.textContent = para; bq.appendChild(p);
  }
  f.appendChild(bq);
  src = src.trim(); url = url.trim();
  if (src || url) {
    const fc = document.createElement('figcaption');
    if (url) { const a = document.createElement('a'); a.href = url; a.setAttribute('href', url); a.textContent = src || url; fc.appendChild(a); }
    else fc.textContent = src;
    f.appendChild(fc);
  }
  f.setAttribute('contenteditable', 'false');
  return f;
}
async function editQuote(fig) {
  let text = '', src = '', url = '';
  if (fig) {
    const bq = fig.querySelector('blockquote');
    const ps = bq ? [...bq.querySelectorAll('p')] : [];
    text = ps.length ? ps.map(p => p.textContent).join('\n') : (bq?.innerText || '');
    const fc = fig.querySelector('figcaption');
    src = (fc?.textContent || '').replace(/^\s*出典[：:]\s*/, '');
    url = fc?.querySelector('a')?.getAttribute('href') || '';
  } else {
    const s = getSelection();
    if (s.rangeCount && !s.getRangeAt(0).collapsed) text = s.toString();
  }
  const r = await dialog({
    title: fig ? '引用を直す' : '引用を入れる',
    fields: [
      { name: 'text', label: '引用する文章（空行で段落を分けます）', type: 'textarea', value: text },
      { name: 'src', label: '出典（書名・記事名・人名など）', value: src, placeholder: '例：〇〇『書名』出版社、2020年' },
      { name: 'url', label: '出典のURL（任意）', type: 'url', value: url, placeholder: 'https://' }
    ],
    primary: fig ? '更新' : '入れる',
    extra: fig ? [{ label: '引用を削除', value: 'delete', cls: 'danger left' }] : []
  });
  if (!r) return;
  if (r.action === 'delete') { fig.remove(); markDirty(); return; }
  if (!r.values.text.trim()) return;
  const nf = buildQuote(r.values);
  if (fig) { fig.replaceWith(nf); markDirty(); }
  else {
    if (text) {
      restoreRange();
      const s = getSelection();
      if (s.rangeCount && !s.getRangeAt(0).collapsed) document.execCommand('delete');
      if (s.rangeCount) savedRange = s.getRangeAt(0).cloneRange();
    }
    insertBlock(nf);
  }
}

/* ---------- 画像 ---------- */
async function prepImage(file) {
  if (file.type === 'image/gif') return { blob: file, ext: 'gif' };
  if (file.type === 'image/svg+xml') return { blob: file, ext: 'svg' };
  const bmp = await createImageBitmap(file);
  const max = 1600, sc = Math.min(1, max / Math.max(bmp.width, bmp.height));
  if (sc === 1 && file.size < 400000 && /jpeg|png|webp/.test(file.type)) {
    return { blob: file, ext: file.type.split('/')[1].replace('jpeg', 'jpg') };
  }
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.86));
  return { blob, ext: 'jpg' };
}
function buildImage(src, caption, isPending) {
  const f = document.createElement('figure'); f.className = 'img';
  const img = document.createElement('img'); img.src = src; img.alt = caption || '';
  if (isPending) img.dataset.pending = '1';
  f.appendChild(img);
  if (caption.trim()) { const fc = document.createElement('figcaption'); fc.textContent = caption.trim(); f.appendChild(fc); }
  f.setAttribute('contenteditable', 'false');
  return f;
}
async function addImageFromFile(file, caption) {
  const prep = await prepImage(file);
  const url = URL.createObjectURL(prep.blob);
  pending.set(url, prep);
  insertBlock(buildImage(url, caption, true));
}
$('filePick').addEventListener('change', async () => {
  const file = $('filePick').files[0]; if (!file) return;
  const prev = URL.createObjectURL(file);
  const r = await dialog({
    title: '画像を入れる',
    fields: [{ type: 'html', html: `<img src="${prev}" alt="">` }, { name: 'cap', label: 'キャプション（任意）', value: '' }],
    primary: '入れる'
  });
  URL.revokeObjectURL(prev);
  if (r) { await addImageFromFile(file, r.values.cap || ''); }
});
async function editImage(fig) {
  const img = fig.querySelector('img');
  const fc = fig.querySelector('figcaption');
  const r = await dialog({
    title: '画像',
    fields: [{ type: 'html', html: `<img src="${esc(img?.getAttribute('src') || '')}" alt="">` }, { name: 'cap', label: 'キャプション', value: fc?.textContent || '' }],
    primary: '更新',
    extra: [{ label: '画像を削除', value: 'delete', cls: 'danger left' }, { label: '上へ', value: 'up' }, { label: '下へ', value: 'down' }]
  });
  if (!r) return;
  if (r.action === 'delete') { fig.remove(); }
  else if (r.action === 'up' && fig.previousElementSibling) fig.previousElementSibling.before(fig);
  else if (r.action === 'down' && fig.nextElementSibling) fig.nextElementSibling.after(fig);
  else {
    const cap = r.values.cap.trim();
    img.alt = cap;
    if (cap) { const c = fc || fig.appendChild(document.createElement('figcaption')); c.textContent = cap; }
    else fc?.remove();
  }
  if (!body.lastElementChild || body.lastElementChild.nodeName !== 'P') body.appendChild(newP());
  markDirty();
}
body.addEventListener('click', e => {
  const fig = e.target.closest('figure');
  if (!fig || !body.contains(fig)) return;
  e.preventDefault();
  if (fig.classList.contains('quote')) editQuote(fig); else editImage(fig);
});

/* ---------- 保存 ---------- */
async function fetchExternalImage(src) {
  // noteの画像は縮小指定（?width= など）を外して元の大きさで取り込む
  if (src.startsWith('https://assets.st-note.com/')) src = src.split('?')[0];
  const r = await fetch(src, { mode: 'cors' });
  if (!r.ok) throw new Error('fetch');
  const blob = await r.blob();
  if (!blob.type.startsWith('image/')) throw new Error('type');
  return prepImage(new File([blob], 'x', { type: blob.type }));
}
let seq = 0;
const stamp = () => Date.now().toString(36) + (seq++).toString(36);

async function serializeBody(id, files) {
  const clone = body.cloneNode(true);
  let extFail = 0;
  for (const img of clone.querySelectorAll('img')) {
    const src = img.getAttribute('src') || '';
    if (pending.has(src)) {
      const { blob, ext } = pending.get(src);
      const path = `images/${id}/${stamp()}.${ext}`;
      files.push({ path, base64: await blobToB64(blob) });
      img.setAttribute('src', '../' + path);
    } else if (src.startsWith(RAW + 'images/')) {
      img.setAttribute('src', '../' + src.slice(RAW.length));
    } else if (/^https?:/.test(src)) {
      try {
        const { blob, ext } = await fetchExternalImage(src);
        const path = `images/${id}/${stamp()}.${ext}`;
        files.push({ path, base64: await blobToB64(blob) });
        img.setAttribute('src', '../' + path);
      } catch { extFail++; }
    }
    img.removeAttribute('data-pending');
  }
  const box = cleanHTML(clone);
  box.querySelectorAll('[data-pending]').forEach(el => el.removeAttribute('data-pending'));
  box.querySelectorAll('img').forEach(img => img.setAttribute('loading', 'lazy'));
  return { html: [...box.children].map(el => el.outerHTML).join('\n'), extFail };
}

$('btnSave').addEventListener('click', async () => {
  const title = $('fTitle').value.trim(), date = $('fDate').value, category = $('fCat').value.trim();
  if (!title || !date || !category) { msg('editMsg', 'タイトル・日付・カテゴリを入れてください。', true); return; }
  $('btnSave').disabled = true;
  msg('editMsg', '公開しています…');
  try {
    const isNew = !cur.id;
    const id = cur.id || newId();
    const files = [];
    const { html, extFail } = await serializeBody(id, files);
    const used = imagePaths(html);
    for (const old of cur.oldImages) if (!used.has(old)) files.push({ path: old, delete: true });
    const list = await readJSON('data/posts.json', []);
    const search = await readJSON('data/search.json', []);
    const entry = { id, title, date, category };
    const i = list.findIndex(p => p.id === id);
    if (i >= 0) list[i] = entry; else list.push(entry);
    list.sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id));
    const text = plainText(html);
    const j = search.findIndex(s => s.id === id);
    if (j >= 0) search[j] = { id, text }; else search.push({ id, text });
    files.push({ path: `posts/${id}.html`, content: renderPost({ id, title, date, category, body: html }, site) });
    files.push({ path: 'data/posts.json', content: JSON.stringify(list, null, 1) + '\n' });
    files.push({ path: 'data/search.json', content: JSON.stringify(search) + '\n' });
    if (cur.hasDraft) {
      const dl = (await readJSON('data/drafts.json', [])).filter(d => d.id !== id);
      files.push({ path: `drafts/${id}.json`, delete: true }, { path: 'data/drafts.json', content: JSON.stringify(dl, null, 1) + '\n' });
    }
    await commit(files, (isNew ? '記事を追加：' : '記事を更新：') + title);
    posts = list;
    cur = { id, isNew: false, published: true, hasDraft: false, oldImages: used };
    pending.forEach((_, u) => URL.revokeObjectURL(u)); pending.clear();
    setBody(html);
    localStorage.removeItem(DRAFT);
    dirty = false;
    history.replaceState(null, '', '#edit/' + encodeURIComponent(id)); lastHash = location.hash;
    updateButtons();
    msg('editMsg', `公開しました。サイトに反映されるまで1分ほどかかります。` +
      (extFail ? `<br>取り込めなかった外部の画像が${extFail}枚あり、元のURLのまま載せています。` : ''));
  } catch (e) { msg('editMsg', errText(e), true); }
  $('btnSave').disabled = false;
});

$('btnDraft').addEventListener('click', async () => {
  const title = $('fTitle').value.trim(), date = $('fDate').value || today(), category = $('fCat').value.trim();
  $('btnDraft').disabled = $('btnSave').disabled = true;
  msg('editMsg', '下書きを保存しています…');
  try {
    const id = cur.id || newId();
    const files = [];
    const { html, extFail } = await serializeBody(id, files);
    const updated = new Date().toISOString();
    const dl = (await readJSON('data/drafts.json', [])).filter(d => d.id !== id);
    dl.unshift({ id, title, category, date, updated });
    files.push({ path: `drafts/${id}.json`, content: JSON.stringify({ id, title, date, category, body: html, updated }, null, 1) + '\n' });
    files.push({ path: 'data/drafts.json', content: JSON.stringify(dl, null, 1) + '\n' });
    await commit(files, '下書きを保存：' + (title || '（無題）'));
    cur.id = id; cur.hasDraft = true;
    pending.forEach((_, u) => URL.revokeObjectURL(u)); pending.clear();
    setBody(html);
    localStorage.removeItem(DRAFT);
    dirty = false;
    history.replaceState(null, '', '#draft/' + encodeURIComponent(id)); lastHash = location.hash;
    updateButtons();
    const t = new Date(); const hm = `${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}`;
    msg('editMsg', `${hm} 下書きを保存しました。サイトには出ません。` + (cur.published ? '公開中の記事はまだ前の内容のままです。' : '') +
      (extFail ? `<br>取り込めなかった外部の画像が${extFail}枚あります。` : ''));
  } catch (e) { msg('editMsg', errText(e), true); }
  $('btnDraft').disabled = $('btnSave').disabled = false;
});

$('btnDiscard').addEventListener('click', async () => {
  if (!cur?.hasDraft || !confirm(cur.published ? '下書きを捨てて、公開中の内容に戻しますか？' : 'この下書きを捨てますか？（元に戻せません）')) return;
  msg('editMsg', '下書きを捨てています…');
  try {
    const id = cur.id;
    const d = await readJSON(`drafts/${id}.json`, null);
    const dl = (await readJSON('data/drafts.json', [])).filter(x => x.id !== id);
    const files = [{ path: `drafts/${id}.json`, delete: true }, { path: 'data/drafts.json', content: JSON.stringify(dl, null, 1) + '\n' }];
    // 公開されていない画像（下書きだけで使っていたもの）も消す
    if (d) for (const path of imagePaths(d.body)) if (!cur.oldImages.has(path)) files.push({ path, delete: true });
    await commit(files, '下書きを破棄：' + (d?.title || id));
    localStorage.removeItem(DRAFT);
    dirty = false;
    location.hash = cur.published ? '#edit/' + encodeURIComponent(id) : '#list';
    if (cur.published) openPost(id);
  } catch (e) { msg('editMsg', errText(e), true); }
});

$('btnView').addEventListener('click', () => { if (cur?.id) window.open(`posts/${cur.id}.html`, '_blank'); });

$('btnDelete').addEventListener('click', async () => {
  if (!cur?.id || !confirm('この記事を削除しますか？（元に戻せません）')) return;
  msg('editMsg', '削除しています…');
  try {
    const m = await import('./gh.js?v=20261216201210'); m.setRepo(site);
    await m.deletePost(cur.id);
    localStorage.removeItem(DRAFT);
    dirty = false;
    location.hash = '#list';
  } catch (e) { msg('editMsg', errText(e), true); }
});

/* ---------- 設定 ---------- */
async function openSettings() {
  show('settings');
  msg('setMsg', '');
  $('sTitle').value = site.title || ''; $('sDesc').value = site.description || '';
}
$('btnSettings').addEventListener('click', async () => {
  const title = $('sTitle').value.trim(); if (!title) return;
  $('btnSettings').disabled = true;
  msg('setMsg', '作り直しています…');
  try {
    const ns = { ...site, title, description: $('sDesc').value.trim() };
    const list = await readJSON('data/posts.json', []);
    const files = [{ path: 'site.json', content: JSON.stringify(ns, null, 1) + '\n' }];
    if (ns.title !== site.title) {
      // 一覧とエディターのページに直接書いてあるサイト名と、タイトル用字体の読み込み文字を差し替える
      for (const path of ['index.html', 'editor.html']) {
        const t = await readText(path); if (t == null) continue;
        files.push({ path, content: t.split(site.title).join(ns.title).split(encodeURIComponent(site.title)).join(encodeURIComponent(ns.title)) });
      }
    }
    for (const p of list) {
      const html = await readText(`posts/${p.id}.html`);
      if (html == null) continue;
      const b = new DOMParser().parseFromString(html, 'text/html').getElementById('body')?.innerHTML.trim() || '';
      files.push({ path: `posts/${p.id}.html`, content: renderPost({ ...p, body: b }, ns) });
    }
    await commit(files, '設定を変更し全記事を作り直し');
    site = ns; $('siteTitle').textContent = site.title;
    msg('setMsg', `保存しました（${list.length}件の記事を作り直しました）。`);
  } catch (e) { msg('setMsg', errText(e), true); }
  $('btnSettings').disabled = false;
});

/* ---------- 起動 ---------- */
document.execCommand('defaultParagraphSeparator', false, 'p');
fetch('site.json', { cache: 'no-store' }).then(r => r.json()).catch(() => ({})).then(s => {
  site = { ...site, ...s };
  O = site.owner; R = site.repo; B = site.branch;
  RAW = `https://raw.githubusercontent.com/${O}/${R}/${B}/`;
  $('siteTitle').textContent = site.title;
  if (!location.hash) history.replaceState(null, '', '#list');
  route();
});

// 一覧ページの編集モード用（GitHub への保存・削除）。編集モードに入ったときだけ読み込む。
const API = 'https://api.github.com';
const KEY = 'njy-token';
let O = 'nzanke', R = 'njyamena', B = 'main';

export function setRepo(site) { O = site.owner || O; R = site.repo || R; B = site.branch || B; }
export const getToken = () => localStorage.getItem(KEY) || '';
export const clearToken = () => localStorage.removeItem(KEY);

async function gh(path, opt = {}, token = getToken()) {
  const r = await fetch(API + path, {
    ...opt, cache: 'no-store',
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' }
  });
  if (!r.ok) { const e = new Error(r.status + ' ' + (await r.text()).slice(0, 200)); e.status = r.status; throw e; }
  return r.status === 204 ? null : r.json();
}
export async function checkToken(token) {
  await gh(`/repos/${O}/${R}`, {}, token);
  localStorage.setItem(KEY, token);
}
async function readText(path) {
  const r = await fetch(`${API}/repos/${O}/${R}/contents/${path}?ref=${B}&t=${Date.now()}`, {
    headers: { Authorization: 'Bearer ' + getToken(), Accept: 'application/vnd.github.raw' }, cache: 'no-store'
  });
  if (r.status === 404) return null;
  if (!r.ok) { const e = new Error(String(r.status)); e.status = r.status; throw e; }
  return r.text();
}
async function commit(files, message) {
  const ref = await gh(`/repos/${O}/${R}/git/ref/heads/${B}`);
  const head = ref.object.sha;
  const c = await gh(`/repos/${O}/${R}/git/commits/${head}`);
  const tree = files.map(f => f.delete
    ? { path: f.path, mode: '100644', type: 'blob', sha: null }
    : { path: f.path, mode: '100644', type: 'blob', content: f.content });
  const t = await gh(`/repos/${O}/${R}/git/trees`, { method: 'POST', body: JSON.stringify({ base_tree: c.tree.sha, tree }) });
  const nc = await gh(`/repos/${O}/${R}/git/commits`, { method: 'POST', body: JSON.stringify({ message, tree: t.sha, parents: [head] }) });
  await gh(`/repos/${O}/${R}/git/refs/heads/${B}`, { method: 'PATCH', body: JSON.stringify({ sha: nc.sha }) });
}

// 記事をまとめて削除する（記事ページ・画像・一覧と検索のデータ・note移設の対応表）を1回の保存で
export async function deletePosts(ids) {
  const list = JSON.parse(await readText('data/posts.json') || '[]');
  const search = JSON.parse(await readText('data/search.json') || '[]');
  const files = [
    { path: 'data/posts.json', content: JSON.stringify(list.filter(p => !ids.includes(p.id)), null, 1) + '\n' },
    { path: 'data/search.json', content: JSON.stringify(search.filter(s => !ids.includes(s.id))) + '\n' }
  ];
  for (const id of ids) {
    const html = await readText(`posts/${id}.html`);
    if (html == null) continue;
    files.push({ path: `posts/${id}.html`, delete: true });
    for (const path of new Set([...html.matchAll(/src="\.\.\/(images\/[^"]+)"/g)].map(m => m[1]))) files.push({ path, delete: true });
  }
  const mapText = await readText('data/note-map.json');
  if (mapText) {
    const map = JSON.parse(mapText);
    const keys = Object.keys(map).filter(k => ids.includes(map[k]));
    if (keys.length) { keys.forEach(k => delete map[k]); files.push({ path: 'data/note-map.json', content: JSON.stringify(map, null, 1) + '\n' }); }
  }
  const dText = await readText('data/drafts.json');
  if (dText) {
    const dl = JSON.parse(dText);
    const hit = dl.filter(d => ids.includes(d.id));
    if (hit.length) {
      files.push({ path: 'data/drafts.json', content: JSON.stringify(dl.filter(d => !ids.includes(d.id)), null, 1) + '\n' });
      hit.forEach(d => files.push({ path: `drafts/${d.id}.json`, delete: true }));
    }
  }
  const names = ids.map(id => list.find(p => p.id === id)?.title || id);
  await commit(files, '記事を削除：' + names.join('／'));
}
export const deletePost = id => deletePosts([id]);

export function errText(e) {
  if (e.status === 401) return '鍵が正しくないか、期限切れです。';
  if (e.status === 403 || e.status === 404) return '鍵にこのリポジトリへの書き込み権限がありません。';
  return 'うまくいきませんでした：' + e.message;
}

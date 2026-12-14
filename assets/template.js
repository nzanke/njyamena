// 記事ページ（posts/<id>.html）の雛形。エディターとサイト生成の両方で使う。

export const ASSET_V = '20261214154055';

export const UD_TEXT = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

export function titleFontLink(title) {
  return `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Dela+Gothic+One&display=swap&text=${encodeURIComponent(title)}">`;
}

export function fontLinks() {
  return `<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;700&family=Zen+Kaku+Gothic+New:wght@400;500;700&display=swap">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=BIZ+UDPGothic:wght@400;700&display=swap">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=BIZ+UDGothic:wght@400;700&display=swap&text=${UD_TEXT}">`;
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function fmtDate(d) {
  return String(d || '').replaceAll('-', '.');
}

export function plainText(html) {
  return String(html || '')
    .replace(/<figcaption[\s\S]*?<\/figcaption>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}

export function firstImage(html) {
  const m = String(html || '').match(/<img[^>]+src="([^"]+)"/);
  return m ? m[1] : '';
}

export const PEN = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true"><path d="M3 13l1-3.2L11.2 2.6l2.2 2.2L6.2 12z"/></svg>';

export const GOATCOUNTER = '<script data-goatcounter="https://nzanke.goatcounter.com/count" async src="//gc.zgo.at/count.js"></script>';

export function renderPost(p, site) {
  const desc = plainText(p.body).slice(0, 110);
  const base = (site.url || '').replace(/\/?$/, '/');
  const url = base + 'posts/' + p.id + '.html';
  let img = firstImage(p.body);
  if (img && img.startsWith('../')) img = base + img.slice(3);
  const cat = encodeURIComponent(p.category);
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(p.title)}｜${esc(site.title)}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(p.title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:site_name" content="${esc(site.title)}">
${img ? `<meta property="og:image" content="${esc(img)}">\n<meta name="twitter:card" content="summary_large_image">` : '<meta name="twitter:card" content="summary">'}
${fontLinks()}
${titleFontLink(site.title)}
<link rel="stylesheet" href="../assets/style.css?v=${ASSET_V}">
</head>
<body>
<header class="top"><div class="top-in">
<div class="top-row">
<a class="brand" href="../">${esc(site.title)}</a>
<form class="top-search" action="../" role="search"><input class="top-q" name="q" type="search" placeholder="記事を検索" aria-label="記事を検索" autocomplete="off"></form>
<div class="top-tools"><div class="about-pop"><button type="button" class="top-help" aria-expanded="false"><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="8"/><path d="M7.9 7.6a2.2 2.2 0 0 1 4.2.8c0 1.5-2.1 1.9-2.1 3.1"/><circle cx="10" cy="14.4" r=".5" fill="currentColor" stroke="none"/></svg><span>サイトについて</span></button><div class="about-card" role="tooltip"><b>このサイトについて</b><div class="about-text"></div></div></div><a class="top-edit" href="../editor.html#edit/${encodeURIComponent(p.id)}" aria-label="編集" title="編集">${PEN}</a></div>
</div>
<nav class="tabs" id="tabs"><a href="../">すべて</a><a href="../?cat=${cat}" class="on">${esc(p.category)}</a></nav>
</div></header>
<div class="wrap">
<main class="article card">
<p class="meta"><time datetime="${esc(p.date)}">${esc(fmtDate(p.date))}</time><a href="../?cat=${cat}">${esc(p.category)}</a></p>
<h1>${esc(p.title)}</h1>
<div class="body" id="body">
${p.body}
</div>
</main>
</div>
<footer class="foot"><a href="../?cat=${cat}">→${esc(p.category)}カテゴリの記事一覧</a><a href="../">→すべての記事一覧</a></footer>
<script>
fetch('../data/posts.json').then(r => r.json()).then(list => {
  const cur = ${JSON.stringify(p.category)}, esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const cats = [...new Set(list.map(p => p.category))];
  document.getElementById('tabs').innerHTML = '<a href="../">すべて</a>' + cats.map(c => \`<a href="../?cat=\${encodeURIComponent(c)}"\${c === cur ? ' class="on"' : ''}>\${esc(c)}</a>\`).join('');
}).catch(() => {});
</script>
<script src="../assets/common.js?v=${ASSET_V}" defer></script>
${GOATCOUNTER}
</body>
</html>
`;
}

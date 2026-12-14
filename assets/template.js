// 記事ページ（posts/<id>.html）の雛形。エディターとサイト生成の両方で使う。

export const UD_TEXT = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

export function titleFontLink(title) {
  return `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Shippori+Mincho+B1:wght@600&display=swap&text=${encodeURIComponent(title)}">`;
}

export function fontLinks() {
  return `<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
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
<link rel="stylesheet" href="../assets/style.css">
</head>
<body>
<div class="wrap">
<header class="site"><a href="../">${esc(site.title)}</a></header>
<main class="article">
<p class="meta"><time datetime="${esc(p.date)}">${esc(fmtDate(p.date))}</time><a href="../?cat=${cat}">${esc(p.category)}</a></p>
<h1>${esc(p.title)}</h1>
<div class="body" id="body">
${p.body}
</div>
</main>
<footer class="site"><a href="../?cat=${cat}">${esc(p.category)}の記事</a><a href="../">記事一覧</a></footer>
</div>
${GOATCOUNTER}
</body>
</html>
`;
}

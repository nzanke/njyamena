// 全ページ共通：ヘッダーの「？」（このサイトについて）
(() => {
  const pop = document.querySelector('.about-pop');
  if (!pop) return;
  const btn = pop.querySelector('.top-help');
  const box = pop.querySelector('.about-text');
  const base = document.querySelector('.brand')?.getAttribute('href') || './';
  let loaded = false;
  function load() {
    if (loaded) return;
    loaded = true;
    fetch(base.replace(/\/?$/, '/') + 'site.json', { cache: 'no-store' }).then(r => r.json()).then(s => {
      box.replaceChildren(...String(s.description || '').split(/\n+/).filter(Boolean).map(t => {
        // [表示する文字](URL) の部分をリンクにする
        const p = document.createElement('p');
        let last = 0;
        for (const m of t.matchAll(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g)) {
          p.append(t.slice(last, m.index));
          const a = document.createElement('a');
          a.href = m[2]; a.textContent = m[1]; a.target = '_blank'; a.rel = 'noopener';
          p.append(a); last = m.index + m[0].length;
        }
        p.append(t.slice(last));
        return p;
      }));
    }).catch(() => { loaded = false; });
  }
  const setOpen = on => { pop.classList.toggle('open', on); btn.setAttribute('aria-expanded', on); if (on) load(); };
  pop.addEventListener('mouseenter', load);
  btn.addEventListener('click', e => { e.stopPropagation(); setOpen(!pop.classList.contains('open')); });
  document.addEventListener('click', e => { if (!pop.contains(e.target)) setOpen(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') setOpen(false); });
})();

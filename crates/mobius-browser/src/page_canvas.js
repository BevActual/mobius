// What a web page lies on. Chromium as Mobius holds it draws every page see-through, over a window of its own that is
// dark gray when Windows is dark; other browsers lay a page on white. So a page that says nothing of its background gets
// one here: the system color Canvas, white, or dark on a page that is itself made for the dark. What the page says
// always wins, also when it says it late. Run once in each page's own frame, as it begins; pages in frames stay
// see-through, and paper is left alone.
(() => {
  if (window.top !== window) return;
  const sheet = new CSSStyleSheet({ media: 'screen' });
  const BODY = ':root>body';
  let rule = '';
  const put = (next) => { if (next !== rule) { sheet.replaceSync(next); rule = next; } };
  const clear = /^rgba\((.+), (0|0?\.\d+)\)$/;
  const of = (el) => {
    const { backgroundColor, backgroundImage } = getComputedStyle(el), m = clear.exec(backgroundColor);
    return { rgb: m?.[1], alpha: m ? Number(m[2]) : 1, image: backgroundImage !== 'none' };
  };
  const body = () => (document.body?.parentElement === document.documentElement ? document.body : null);

  const look = () => {
    const root = document.documentElement;
    if (!root) return;
    if (!document.adoptedStyleSheets.includes(sheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    // As the page itself has it, with no fading between what it had and has.
    put(`:root,${BODY}{transition:none!important}`);
    let own = of(root), where = ':root';
    const inner = body() && of(body());
    // A body's background is the whole page's while the root has none.
    if (own.alpha === 0 && !own.image && inner && (inner.alpha > 0 || inner.image)) { own = inner; where = BODY; }
    if (own.alpha === 1) { put(''); return; }
    if (own.alpha === 0 && where === ':root') {
      // The weakest there is, so that a background the page gives its root later takes its place by itself.
      put('@layer{:root{background-color:Canvas}}');
      if (of(root).alpha > 0) return;
    }
    put(`${where}{background-color:${own.alpha === 0 ? 'Canvas' : `color-mix(in srgb,rgb(${own.rgb}) ${own.alpha * 100}%,Canvas)`}!important}`);
  };

  // Looked at again when it may have changed: every frame while the page loads, once a second after that, and at once
  // when the page's styles or the theme change.
  let seen = '';
  const sign = () => [document.documentElement, body()].map((el) => { const s = el && getComputedStyle(el); return s ? `${s.backgroundColor} ${s.backgroundImage}` : ''; }).join('|') + document.styleSheets.length + document.adoptedStyleSheets.length;
  const check = () => { if (sign() !== seen) { look(); seen = sign(); } };
  const again = () => { look(); seen = sign(); };
  // A color given by force hides what the page has under it, so then only a full look tells.
  const soonest = () => (rule.includes('!important') ? again() : check());
  let due = false;
  const styles = new MutationObserver((changes) => {
    if (changes.some((c) => c.type === 'childList')) { again(); return; }
    if (due) return;
    due = true;
    requestAnimationFrame(() => { due = false; soonest(); });
  });
  let watched = [];
  const watch = () => {
    const now = [document.documentElement, document.head, body()];
    if (now.every((el, i) => el === watched[i])) return;
    styles.disconnect();
    watched = now;
    for (const el of [now[0], now[2]]) if (el) styles.observe(el, { attributes: true, childList: el === now[0] });
    if (now[1]) styles.observe(now[1], { childList: true });
  };
  const frame = () => { watch(); check(); if (document.readyState !== 'complete') requestAnimationFrame(frame); };
  frame();
  addEventListener('load', () => { watch(); again(); });
  document.addEventListener('load', (e) => { if (e.target.localName === 'link') again(); }, true);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', again);
  setInterval(() => { if (document.visibilityState === 'visible') { watch(); soonest(); } }, 1000);
})

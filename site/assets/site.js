// The website's movement and its app dock. Everything can be read and every link works without this file.
const $ = (s, from = document) => from.querySelector(s);
const $$ = (s, from = document) => [...from.querySelectorAll(s)];
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const part = (p, from, to) => Math.min(1, Math.max(0, (p - from) / (to - from)));
const ease = (t) => 1 - (1 - t) ** 3;

/* Hero: the apps gather behind the window as it comes up. */
const sky = $$('.sky .tile');
const heroWindow = $('.hero-window');
let homes = [];
const wide = matchMedia('(min-width: 901px)');
function measureSky() {
  sky.forEach((t) => { t.style.transform = ''; });
  const w = heroWindow.getBoundingClientRect();
  const at = { x: w.left + w.width / 2, y: w.top + w.height * 0.3 };
  homes = sky.map((t) => { const r = t.parentElement.getBoundingClientRect(); return { x: at.x - (r.left + t.offsetLeft + t.offsetWidth / 2), y: at.y - (r.top + t.offsetTop + t.offsetHeight / 2) }; });
}
function gather() {
  if (!wide.matches) return;
  sky.forEach((t, i) => {
    const p = part(scrollY, innerHeight * (0.02 + (i % 7) * 0.02), innerHeight * (0.62 + (i % 5) * 0.03));
    // Down first, then in, so none of them crosses the words.
    t.style.transform = p ? `translate(${homes[i].x * p ** 6}px, ${homes[i].y * p ** 1.1}px) scale(${1 - p * 0.55})` : '';
  });
}

/* One email becomes an event, a task and a document: each card grows out of the words that asked for it. */
const magic = $('.magic');
const care = $('.care');
const cards = $$('.card').map((card, i) => ({ card, words: $(`mark[data-for="${card.dataset.card}"]`), from: 0.3 + i * 0.16, dx: 0, dy: 0 }));
function measureMagic() {
  for (const c of cards) {
    c.card.style.transform = '';
    const a = c.words.getClientRects()[0], b = c.card.getBoundingClientRect();
    c.dx = a.left - b.left; c.dy = a.top - b.top;
  }
}
function tell(p) {
  cards.forEach((c, i) => {
    c.words.style.setProperty('--on', part(p, 0.03 + i * 0.05, 0.1 + i * 0.05));
    const t = ease(part(p, c.from, c.from + 0.17));
    c.words.classList.toggle('go', t > 0 && t < 1);
    c.card.style.opacity = Math.min(1, t * 2.5);
    c.card.style.transform = t === 1 ? '' : `translate(${c.dx * (1 - t)}px, ${c.dy * (1 - t)}px) scale(${0.3 + 0.7 * t})`;
  });
  const step = p < 0.23 ? 'ask' : p < 0.28 ? 'press' : p < 0.82 ? 'now' : 'done';
  care.dataset.step = step;
  document.body.classList.toggle('working', step === 'now');
}
let live = false;
function setMagic() {
  live = !calm && wide.matches && innerHeight >= 700;
  magic.toggleAttribute('data-live', live);
}
function scrollMagic() {
  if (!live) return;
  const r = magic.getBoundingClientRect();
  if (r.bottom < 0) document.body.classList.remove('working');
  else tell(part(-r.top + 54, 0, r.height - innerHeight));
}
/** On a phone there is no room to hold the page still, so it plays by itself once it is in view. */
function playMagic() {
  if (live || calm) return;
  measureMagic();
  const start = performance.now();
  const step = (now) => { const p = (now - start) / 5200; tell(Math.min(p, 1)); if (p < 1 && !live) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

function layout() {
  if (!sky.length) return;
  setMagic();
  if (!calm) measureSky();
  if (live) measureMagic();
  onScroll();
}
let due = false;
function onScroll() {
  due = false;
  if (calm) return;
  gather();
  scrollMagic();
}
if (sky.length) {
  addEventListener('scroll', () => { if (!due) { due = true; requestAnimationFrame(onScroll); } }, { passive: true });
  // Only a change of width moves things: a phone's address bar changes the height all the time.
  let width = innerWidth, height = innerHeight;
  addEventListener('resize', () => { if (innerWidth !== width || (wide.matches && innerHeight !== height)) { width = innerWidth; height = innerHeight; layout(); } });
  document.fonts.ready.then(layout);
  if (!calm) {
    const once = new IntersectionObserver((seen) => { if (seen.some((s) => s.isIntersecting)) { once.disconnect(); playMagic(); } }, { threshold: 0.35 });
    setMagic();
    if (!live) { tell(0); once.observe($('.email')); }
    const rise = new IntersectionObserver((seen) => seen.forEach((s) => { if (s.isIntersecting) { s.target.dataset.rise = 'in'; rise.unobserve(s.target); } }), { rootMargin: '0px 0px -12% 0px' });
    $$('.moments-top, .reel, .apps > h2, .app-view, .studio > *, .decide > *, .yours h2, .yours dl > div, .last > *').forEach((e) => { if (e.getBoundingClientRect().top > innerHeight) { e.dataset.rise = ''; rise.observe(e); } });
  }
}

/* The bar takes the studio's dark while it is over it. */
const nav = $('.nav'), dark = $('[data-dark]');
if (dark) {
  new IntersectionObserver(([s]) => nav.classList.toggle('on-dark', s.isIntersecting), { rootMargin: '-27px 0px -96% 0px' }).observe(dark);
}

/* The reel's arrows. */
const reel = $('.reel');
if (reel) {
  const arrows = $$('[data-go]');
  const step = () => reel.children[1].offsetLeft - reel.children[0].offsetLeft;
  arrows.forEach((b) => b.addEventListener('click', () => reel.scrollBy({ left: Number(b.dataset.go) * step(), behavior: calm ? 'auto' : 'smooth' })));
  reel.addEventListener('scroll', () => { arrows[0].disabled = reel.scrollLeft < 8; arrows[1].disabled = reel.scrollLeft > reel.scrollWidth - reel.clientWidth - 8; }, { passive: true });
}

/* The dock: pick an app, see it. Arrow keys, Home and End move along it. */
const tabs = $$('.dock [role=tab]');
const view = $('.app-view');
let asked = 0;
async function show(tab) {
  const name = tab.getAttribute('aria-label'), id = tab.id.slice(4), mine = ++asked;
  tabs.forEach((t) => { t.setAttribute('aria-selected', String(t === tab)); t.tabIndex = t === tab ? 0 : -1; });
  view.setAttribute('aria-labelledby', tab.id);
  $('.app-line b').textContent = name;
  $('.app-line span').textContent = tab.dataset.line;
  const next = view.firstElementChild.cloneNode(true);
  const img = $('img', next);
  $('source', next).srcset = `/assets/shots/${id}-dark.webp`;
  img.src = `/assets/shots/${id}.webp`;
  img.alt = `${name} in Mobius`;
  img.loading = 'eager';
  await img.decode().catch(() => {});
  if (mine !== asked) return;
  next.className = 'in';
  view.append(next);
  setTimeout(() => { while (view.children.length > 1 && view.firstElementChild !== next) view.firstElementChild.remove(); }, 520);
}
tabs.forEach((tab, i) => {
  tab.addEventListener('click', () => show(tab));
  tab.addEventListener('keydown', (e) => {
    const to = { ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i - 1 + tabs.length) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    tabs[to].focus();
    show(tabs[to]);
  });
});

/* Keep, Discard and Undo, to try. */
const trial = $('.try');
trial?.addEventListener('click', (e) => {
  const to = e.target.closest('[data-do]')?.dataset.do;
  if (!to) return;
  trial.dataset.state = to;
  $('.try-say').textContent = { new: 'Mobius added this', kept: 'Kept', gone: 'Discarded' }[to];
  $(to === 'new' ? '[data-do=kept]' : '[data-do=new]', trial).focus();
});

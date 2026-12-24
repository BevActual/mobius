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
    $$('.moments-top, .reel, .apps > h2, .app-view, .talk > *, .studio > *, .decide > *, .yours h2, .yours dl > div, .last > *').forEach((e) => { if (e.getBoundingClientRect().top > innerHeight) { e.dataset.rise = ''; rise.observe(e); } });
  }
}

/* Mobius Live: what you say, what it does, and a change of mind. Then it waits for you, as the real one does. */
const scene = $('.talk-scene');
if (scene) {
  const bar = $('.live-bar'), says = $('.live-says'), words = $('span', says), count = $('i', says), again = $('.talk-again');
  let playing = 0;
  const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
  const glass = $('.live-glass', bar);
  /** One body that changes shape: the glass goes from its old size to its new one, and the new words come into focus. */
  const say = (at, text, { step = '', quote = false, working = false, app = '', reach = 0 } = {}) => {
    const was = glass.getBoundingClientRect();
    scene.dataset.at = at;
    words.textContent = quote ? `“${text}”` : text;
    count.textContent = step;
    says.toggleAttribute('data-words', at === 'said');
    bar.classList.toggle('working', working);
    bar.toggleAttribute('data-lit', at !== 'ask');
    bar.dataset.app = app;
    bar.style.setProperty('--reach', reach);
    bar.style.setProperty('--voice', 0);
    if (calm) return;
    glass.getAnimations().forEach((a) => a.cancel());
    const now = bar.getBoundingClientRect();
    glass.animate([{ inset: `${was.top - now.top}px ${now.right - was.right}px ${now.bottom - was.bottom}px ${was.left - now.left}px` }, { inset: '0px' }], { duration: 520, easing: 'cubic-bezier(.25,1.15,.4,1)' });
    (at === 'ask' ? $$('.live-ask > *', bar) : [says]).forEach((e) => e.animate([{ opacity: 0, filter: 'blur(5px)' }, { opacity: 1, filter: 'blur(0px)' }], { duration: 320, delay: now.height - was.height > 40 ? 150 : 70, fill: 'backwards', easing: 'ease-out' }));
  };
  /** You are talking: the light follows your voice. */
  const hear = async (ms) => {
    say('hear', 'Hearing you', { reach: 0.25 });
    let voice = 0;
    for (let t = 0; t < ms; t += 120) {
      voice += ((calm ? 0.4 : 0.15 + 0.85 * Math.random()) - voice) * 0.6;
      bar.style.setProperty('--voice', voice.toFixed(2));
      bar.style.setProperty('--reach', (0.25 + 0.75 * voice).toFixed(2));
      await wait(120);
    }
  };
  const play = async (steps) => {
    const mine = ++playing;
    for (const step of steps) { if (mine !== playing) return; await step(); }
  };
  const week = (n) => () => { scene.dataset.week = n; };
  const changing = () => say('work', 'Changing an event', { step: '1 of 2', working: true, app: 'calendar', reach: 0.5 });
  const start = () => {
    again.hidden = true;
    return play([
      week(1), () => say('listen', 'Listening'), () => wait(900),
      () => hear(1700), () => say('said', 'Move the design review to Friday at two and tell Priya', { quote: true, working: true, reach: 0.3 }), () => wait(2700),
      changing, () => wait(1300), week(2), () => wait(1300),
      () => hear(1000), () => say('said', 'Actually, make it three', { quote: true, working: true, app: 'calendar', reach: 0.5 }), () => wait(2100),
      changing, () => wait(1000), week(3), () => wait(1300),
      () => say('ask', ''),
    ]);
  };
  const end = [() => wait(3600), () => say('listen', 'Listening'), () => { again.hidden = false; }];
  scene.addEventListener('click', (e) => {
    const send = e.target.closest('[data-send]')?.dataset.send;
    if (send === 'yes') play([() => say('work', 'Sending an email', { step: '2 of 2', working: true, app: 'mail', reach: 1 }), () => wait(1500), () => say('said', 'Done. It’s Friday at three, and Priya knows.', { reach: 1 }), ...end]);
    if (send === 'no') play([() => say('said', 'All right. It’s moved, and nothing was sent.', { reach: 1 }), ...end]);
  });
  again.addEventListener('click', start);
  if (!calm) {
    scene.dataset.week = 1;
    say('listen', 'Listening');
    const seen = new IntersectionObserver(([s]) => { if (s.isIntersecting) { seen.disconnect(); start(); } }, { threshold: 0.55 });
    seen.observe($('.talk-view'));
  }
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

/* An app whose example is heard: the sound loads only when it is asked for, and stops when another app is shown. */
let sound = null;
function listenTo(id) {
  const b = document.createElement('button');
  b.type = 'button';
  const say = (on) => { b.textContent = on ? 'Pause' : 'Listen'; b.classList.toggle('on', on); };
  say(false);
  b.className = 'listen';
  b.addEventListener('click', () => {
    if (!sound) {
      sound = new Audio(`/assets/shots/${id}.mp3`);
      sound.volume = .8;
      sound.addEventListener('play', () => say(true));
      ['pause', 'ended', 'error'].forEach((e) => sound?.addEventListener(e, () => say(false)));
    }
    if (sound.paused) sound.play().catch(() => say(false)); else sound.pause();
  });
  return b;
}
async function show(tab) {
  const name = tab.getAttribute('aria-label'), id = tab.id.slice(4), mine = ++asked;
  tabs.forEach((t) => { t.setAttribute('aria-selected', String(t === tab)); t.tabIndex = t === tab ? 0 : -1; });
  view.setAttribute('aria-labelledby', tab.id);
  const line = $('.app-line');
  $('.app-name', line).textContent = name;
  $('h3', line).textContent = tab.dataset.say;
  $('.app-more', line).textContent = tab.dataset.line;
  sound?.pause();
  sound = null;
  const go = $('.app-go a', line);
  go.href = tab.dataset.page;
  go.textContent = `More about ${name}`;
  if ('listen' in tab.dataset) $('.app-more', line).append(listenTo(id));
  line.classList.remove('in');
  void line.offsetWidth;
  line.classList.add('in');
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

// The page a game is drawn in. Whoever shows it (Mobius's Play app) sends `{ ask, files? }` messages, which the engine
// takes from `playAsks` (src/live.rs), and is sent back what the engine says. On a page of its own the game's files are
// in the page, and nobody is asked.
const words = document.querySelector('p');
const canvas = document.querySelector('canvas');
const own = document.getElementById('game');
const shown = window.parent !== window && !own;
const tell = (what) => { if (shown) window.parent.postMessage(what, '*'); };
const status = (text) => { words.textContent = text; words.hidden = !text; };

globalThis.playAsks = [];
globalThis.playSays = (text) => {
  const what = JSON.parse(text);
  if (what.stopped) { stop(what.stopped, 'The game stopped: this computer’s graphics started again. Load the page to go on.'); return; }
  if (what.ready) status('');
  if (own) keep(what);
  tell(what);
};
/** A page of its own keeps how far one has come in the browser, where there is a place for it. */
const place = `play-saved:${location.pathname}`;
let saved = null;
function keep(what) {
  try {
    if (what.ready && saved) { globalThis.playAsks.push({ ask: JSON.stringify({ do: 'go_on', saved }) }); saved = null; }
    if (what.saved) localStorage.setItem(place, what.saved);
    if (what.won) localStorage.removeItem(place);
  } catch { /* Not kept. */ }
}
/** What stops a game is said once; it is started again by loading the page again. */
let stopped = false;
function stop(why, words_) {
  if (stopped) return;
  stopped = true;
  status(words_);
  tell({ stopped: why });
}
const flow = (e) => String(e?.message ?? e).includes('control flow');
addEventListener('error', (e) => { if (!flow(e.error ?? e.message)) stop(String(e.message), 'The game stopped.'); });
addEventListener('unhandledrejection', (e) => { if (!flow(e.reason)) stop(String(e.reason), 'The game stopped.'); });

// Some browsers never give a page the mouse (the one inside Mobius is one): then the game looks round with the mouse as it
// is, and turns on by itself at the edges (src/camera.rs). One that only says not now is asked again at the next press.
const hold = Element.prototype.requestPointerLock;
const refused = (e) => { if (!hold || e?.name === 'UnknownError' || e?.name === 'NotSupportedError') globalThis.playFree = true; };
Element.prototype.requestPointerLock = function request(...how) { try { hold.apply(this, how)?.catch?.(refused); } catch (e) { refused(e); } };

// A screen of 240 pictures a second gets every second one: nobody sees the rest, and a laptop's card that draws them all gets
// too warm and slows down. Which ones are drawn goes by the screen, so that they are as far apart as each other.
const pace = paced(requestAnimationFrame.bind(window)), frame = pace.ask, unframe = pace.leave;
/** Asks for pictures as `native` does, and leaves out those past what is needed. */
function paced(native) {
  const asked = new Map();
  let ids = 0, every = 1, left = 1, at = 0, gaps = [], fewer = 0;
  // How many the screen shows: the shortest times from one to the next, since a late one only makes them longer. A screen that
  // shows fewer is believed when it was so three times, and one that shows more at once.
  const learn = (now) => {
    if (now - at > 1) gaps.push(now - at);
    at = now;
    if (gaps.length < 40) return;
    const so = Math.max(1, Math.floor(1000 / gaps.sort((a, b) => a - b)[3] / 118));
    gaps = [];
    fewer = so < every ? fewer + 1 : 0;
    if (so > every || fewer > 2) { every = so; fewer = 0; }
  };
  const next = (id) => native((now) => {
    if (now !== at) { learn(now); left -= 1; }
    const then = asked.get(id);
    if (!then) return;
    if (left > 0) { next(id); return; }
    left = every;
    asked.delete(id);
    then(now);
  });
  return { ask: (then) => { asked.set(++ids, then); next(ids); return ids; }, leave: (id) => { asked.delete(id); } };
}

// A game nobody sees (Mobius is minimized) draws nothing: its frames wait. What it is told meanwhile still gets a few, so
// that it takes a change, falls silent and gives a picture it is asked for.
const waits = new Map();
let resting = false, few = 0, last = 0;
globalThis.requestAnimationFrame = (then) => { if (!resting || few-- > 0) return frame(then); waits.set(--last, then); return last; };
globalThis.cancelAnimationFrame = (id) => { if (!waits.delete(id)) unframe(id); };
function told(ask) {
  if (ask.startsWith('{"do":"rest"')) resting = JSON.parse(ask).on;
  few = 4;
  const all = [...waits.values()];
  waits.clear();
  for (const then of all) requestAnimationFrame(then);
}

const unpacked = (body) => new Response(body.pipeThrough(new DecompressionStream('gzip')), { headers: { 'content-type': 'application/wasm' } });
const bytesOf = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

let started = false;
async function start(files) {
  started = true;
  status('Getting the game ready');
  if (!(await navigator.gpu?.requestAdapter())) { stop('no-webgpu', shown ? 'This computer’s graphics can’t draw games here.' : 'This browser can’t draw it. Try the newest Chrome, Edge or Safari.'); return; }
  globalThis.playFiles = files;
  try {
    const held = (id) => bytesOf(document.getElementById(id).textContent);
    const engine = own ? { script: URL.createObjectURL(new Blob([held('script')], { type: 'text/javascript' })), program: async () => unpacked(new Blob([held('engine')]).stream()) } : { script: './mobius-play.js', program: async () => unpacked((await fetch('./mobius-play.wasm.gz')).body) };
    const { default: begin } = await import(engine.script);
    // Starting hands over to the browser's own frames by throwing, which is not a failure.
    await begin({ module_or_path: engine.program() }).catch((e) => { if (!flow(e)) throw e; });
  } catch (e) { stop(String(e), 'The game could not start.'); return; }
  canvas.focus();
}

/** Pictures asked for, as wide as asked: taken when the engine has just drawn, since what is drawn is gone once it is shown. */
const pictures = [];
let building = false;
globalThis.playDrew = () => {
  for (const { wide, id } of pictures.splice(0)) {
    const small = document.createElement('canvas');
    small.width = wide;
    small.height = Math.max(1, Math.round((wide * canvas.height) / Math.max(1, canvas.width)));
    small.getContext('2d').drawImage(canvas, 0, 0, small.width, small.height);
    tell({ picture: small.toDataURL('image/jpeg', 0.86), id });
  }
};

if (own) {
  const game = JSON.parse(own.textContent);
  document.title = game.name;
  try { saved = localStorage.getItem(place); } catch { /* None. */ }
  await start(Object.fromEntries(Object.entries(game.files).map(([path, text]) => [path, bytesOf(text)])));
} else {
  addEventListener('message', (e) => {
    if (e.source !== window.parent || !e.data) return;
    if (e.data.picture) { pictures.push(e.data.picture); told(''); }
    if (!e.data.ask) return;
    if (e.data.ask.startsWith('{"do":"build"')) building = JSON.parse(e.data.ask).on;
    if (started) { globalThis.playAsks.push(e.data); told(e.data.ask); }
    else if (e.data.files && JSON.parse(e.data.ask).do === 'open') void start(e.data.files);
  });
  // Keys that are Mobius's, not the game's, go to Mobius.
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && globalThis.playHolds && !document.pointerLockElement) return;
    // One of these alone goes with what the mouse does, which is the game's.
    if (/^(Control|Meta|Alt|Shift)$/.test(e.key)) return;
    const mobius = e.ctrlKey || e.metaKey || e.altKey || /^(Escape|Delete|Backspace|F\d+)$/.test(e.key);
    // While it is built in, a few letters are for both: looking at a thing, and the grid.
    if (building && !mobius && /^[fg]$/i.test(e.key)) tell({ key: { key: e.key, code: e.code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: e.shiftKey, repeat: e.repeat } });
    if (!mobius) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    // The mouse that a game holds is given back first.
    if (e.key === 'Escape' && document.pointerLockElement) { document.exitPointerLock(); return; }
    const { key, code, ctrlKey, metaKey, altKey, shiftKey, repeat } = e;
    tell({ key: { key, code, ctrlKey, metaKey, altKey, shiftKey, repeat } });
  }, true);
  // A key held since before the game had the keyboard is told to it as the mouse goes down, so that Shift adds to what is chosen.
  const held = new Set();
  const ONES = { Shift: 'shiftKey', Control: 'ctrlKey', Meta: 'metaKey' };
  addEventListener('keydown', (e) => { if (ONES[e.key]) held.add(e.key); }, true);
  addEventListener('keyup', (e) => held.delete(e.key), true);
  addEventListener('blur', () => held.clear());
  addEventListener('pointerdown', (e) => {
    canvas.focus();
    for (const [key, is] of Object.entries(ONES)) if (e[is] && !held.has(key)) canvas.dispatchEvent(new KeyboardEvent('keydown', { key, code: `${key}Left`, bubbles: true }));
    tell({ pressed: true });
  }, true);
  tell({ here: true });
}

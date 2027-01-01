// Runs first in a Mobius window's page: leaves the window's key and name for src/bridge/transport.ts (its calls into Rust
// are refused without the key), and makes the title row drag the window. The shell calls it with the window's label and
// key, and the system it runs on. It runs in the window's own page alone, never in a page framed in it.
(function (label, key, system) {
  'use strict';
  window.__MOBIUS_DOOR__ = key;
  window.__MOBIUS_WINDOW__ = label;
  const ask = (command) => fetch(`/__ipc/${command}`, { method: 'POST', body: '{}', headers: { 'mobius-door': key } });

  // The title row drags the window, and a double click maximises it. What can be pressed is
  // left alone; `data-tauri-drag-region` says which rows drag: by themselves, or with all that is in them (`deep`).
  const CLICKABLE = new Set(['A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'LABEL', 'SUMMARY']);
  const ROLES = new Set(['button', 'link', 'menuitem', 'tab', 'checkbox', 'radio', 'switch', 'option']);
  const clickable = (el) => CLICKABLE.has(el.tagName)
    || (el.hasAttribute('contenteditable') && el.getAttribute('contenteditable') !== 'false')
    || (el.hasAttribute('tabindex') && el.getAttribute('tabindex') !== '-1')
    || ROLES.has(el.getAttribute('role'));
  const drags = (path) => {
    for (const el of path) {
      if (!(el instanceof HTMLElement)) continue;
      const region = el.getAttribute('data-tauri-drag-region');
      if (clickable(el) && region === null) return false;
      if (region === null) continue;
      if (region === 'false') return false;
      if (region === 'deep') return true;
      if (region === '' || region === 'true') return el === path[0];
    }
    return false;
  };
  // Windows: the page is drawn right up to the window's top edge, so the page answers for it. `data-top-edge` is there
  // while there is an edge to pull (WindowButtons.tsx); what can be pressed keeps its press up to the edge.
  const EDGE = 6;
  const onEdge = (e) => system === 'windows' && e.clientY < EDGE && document.documentElement.hasAttribute('data-top-edge') && drags(e.composedPath());
  if (system === 'windows') document.addEventListener('mousemove', (e) => document.documentElement.toggleAttribute('data-at-edge', e.buttons === 0 && onEdge(e)), { passive: true });
  // macOS zooms as the second click is let go of, if the pointer has not moved since; elsewhere the press does it.
  let pressed = null;
  document.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || (e.detail !== 1 && e.detail !== 2) || !drags(e.composedPath())) return;
    if (system === 'mac' && e.detail === 2) {
      pressed = { x: e.clientX, y: e.clientY };
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    void ask(onEdge(e) ? 'resize-top' : e.detail === 2 ? 'maximize' : 'drag');
  });
  if (system === 'mac') {
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0 && e.detail === 2 && pressed?.x === e.clientX && pressed.y === e.clientY && drags(e.composedPath())) void ask('maximize');
      pressed = null;
    });
  }
})

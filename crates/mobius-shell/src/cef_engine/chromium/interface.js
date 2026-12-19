// Runs first in a Mobius window's page when Chromium draws it: leaves the window's key for src/bridge/transport.ts (its
// calls into Rust are refused without it), says which window this is as Tauri does, and makes the title row drag the
// window. The shell calls it with the window's label and key.
(function (label, key) {
  'use strict';
  window.__MOBIUS_CEF__ = key;
  window.__TAURI_INTERNALS__ = { metadata: { currentWindow: { label }, currentWebview: { label, windowLabel: label } } };
  const ask = (command) => fetch(`/__ipc/${command}`, { method: 'POST', body: '{}', headers: { 'mobius-door': key } });

  // The title row drags the window, and a double click maximises it: the same rules as Tauri's own script.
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
  document.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || (e.detail !== 1 && e.detail !== 2) || !drags(e.composedPath())) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    void ask(e.detail === 2 ? 'maximize' : 'drag');
  });
})

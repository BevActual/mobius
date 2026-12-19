// What the interface expects of the shell (Tauri's internals, as far as src/bridge/tauri.ts and Tauri's own script
// package use them), over Mobius's door in Chromium: calls go out as requests only this window's page can make, and
// events come in through `__MOBIUS_EVENT__`. Runs first in the page; the shell calls it with the window's label and key.
(function (label, key) {
  'use strict';
  let next = 1;
  const callbacks = new Map();
  const listeners = new Map();
  const ask = (command, body, headers) => fetch(`/__mobius/${command}`, { method: 'POST', body, headers: { ...headers, 'mobius-door': key } });
  const askJson = async (command, args) => {
    const reply = await (await ask(command, JSON.stringify(args ?? {}))).json();
    if ('error' in reply) throw reply.error;
    return reply.ok;
  };
  const invoke = async (command, args, options) => {
    switch (command) {
      case 'plugin:event|listen': {
        // In place before the shell is asked, so an event that comes with the answer is not missed.
        const id = next++;
        if (!listeners.has(args.event)) listeners.set(args.event, new Map());
        listeners.get(args.event).set(id, args.handler);
        await askJson('listen', { event: args.event });
        return id;
      }
      case 'plugin:event|unlisten':
        listeners.get(args.event)?.delete(args.eventId);
        return null;
      case 'plugin:window|start_dragging': return askJson('drag');
      case 'plugin:window|internal_toggle_maximize': return askJson('maximize');
      case 'mp4_part': {
        const reply = await ask('mp4_part', args, options?.headers);
        if (!reply.ok) throw await reply.text();
        return null;
      }
      case 'mp4_finish': {
        const reply = await ask('mp4_finish', JSON.stringify(args));
        if (!reply.ok) throw await reply.text();
        return reply.arrayBuffer();
      }
      case 'bridge': return askJson('bridge', args);
      default: throw { kind: 'not_available', message: `${command} is not here.` };
    }
  };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label }, currentWebview: { label, windowLabel: label } },
    invoke,
    transformCallback(callback, once = false) {
      const id = next++;
      callbacks.set(id, (message) => { if (once) callbacks.delete(id); callback?.(message); });
      return id;
    },
    unregisterCallback(id) { callbacks.delete(id); },
    convertFileSrc(file, protocol = 'asset') { return `http://${protocol}.localhost/${encodeURIComponent(file)}`; },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener(event, id) { listeners.get(event)?.delete(id); } };
  Object.defineProperty(window, '__MOBIUS_EVENT__', {
    value(event, payload) {
      for (const [id, callback] of [...(listeners.get(event) ?? [])]) callbacks.get(callback)?.({ event, id, payload });
    },
  });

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
    void invoke(e.detail === 2 ? 'plugin:window|internal_toggle_maximize' : 'plugin:window|start_dragging');
  });
})

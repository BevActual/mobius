// One step on a page, on a thing page_look.js numbered. Runs in Mobius's own world of the page. What sends, pays, books,
// deletes or agrees is not done here unless `ask.agreed` says the person said yes to this very step: the answer says it is
// `final`, and why. What is secret is never typed: the answer says it is for the `person`.
((ask) => {
  const kept = globalThis.__mobiusThings;
  const no = (what, more = {}) => ({ ok: false, what, ...more });
  const clean = (s, most = 80) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > most ? `${t.slice(0, most - 1)}…` : t; };
  const el = ask.n === undefined ? null : kept?.by.get(ask.n)?.deref();
  if (ask.n !== undefined && !el?.isConnected) return no(`there is no [${ask.n}] on the page now: look at it again`);
  const win = el?.ownerDocument.defaultView ?? window, doc = el?.ownerDocument ?? document;
  const { nameOf, secret } = kept?.tell ?? {};
  const name = el ? nameOf(el) : '';
  if (ask.control !== undefined && clean(ask.control, 120) !== clean(name, 120)) return no(`[${ask.n}] is called "${clean(name)}" on the page, not "${clean(ask.control)}": look at it again`);
  const called = el ? `[${ask.n}] "${clean(name)}"` : '';

  // ---- what is final ----
  const DOES = /\b(send|submit|pay|purchase|buy|order|check ?out|delete|remove|erase|uninstall|install|transfer|confirm|sign|publish|post|share|reply|forward|accept|approve|format|reset|empty|discard|wipe|donate|subscribe|unsubscribe|book|reserve|invite|apply|withdraw|deactivate|save|update|register|enrol|enroll|finish|complete|bid|vote|report|block)\b/i;
  const LINK_DOES = /^(delete|remove|erase|unsubscribe|confirm|pay\b|place|buy now|cancel .|withdraw|deactivate|accept|approve|send)/i;
  const MOVES = /^(next|continue|back|previous|go back|search|find|filter|filters|apply filters?|show|view|see|read|more|load more|close|cancel|open|edit|choose|select|details|skip|menu|go|ok|start|sign ?in|log ?in|sort|expand|collapse|play|pause)\b[^,;]{0,40}$|^add to (cart|basket|bag|list|wish ?list|favou?rites)$|^[×✕x<>‹›«»+−-]$/i;
  const AGREES = /\b(agree|accept|consent|terms|conditions|authori[sz]e|certify|confirm|declare|acknowledge|waive)\b/i;
  const CANCELS = /^cancel (?!and go back|editing)\S/i;
  const secrets = (root) => [...root.querySelectorAll('input')].filter((i) => i.type !== 'hidden' && secret(i));
  const ofForm = (form) => {
    const pays = secrets(form).some((i) => i.type !== 'password');
    const signs = secrets(form).some((i) => i.type === 'password');
    const looks = form.getAttribute('role') === 'search' || form.closest('[role="search"]') || (form.method === 'get' && [...form.elements].filter((i) => ['text', 'search'].includes(i.type)).length === 1 && form.querySelectorAll('textarea,input[type="file"]').length === 0);
    return { pays, signs, looks };
  };
  /** Why pressing this can't be taken back, or null. */
  const finalBy = (b) => {
    const said = clean(nameOf(b), 200);
    const form = b.form ?? null;
    const submits = form && ((b.tagName === 'BUTTON' && b.type === 'submit') || (b.tagName === 'INPUT' && ['submit', 'image'].includes(b.type)));
    const link = b.tagName === 'A' && b.hasAttribute('href') && !/^(#|javascript:)/i.test(b.getAttribute('href'));
    if (submits) {
      const f = ofForm(form);
      if (f.signs) return { person: 'it signs in' };
      if (f.pays) return { final: 'its form holds payment or personal details' };
      if (f.looks) return null;
    }
    if (!said && !b.hasAttribute('aria-haspopup') && !b.hasAttribute('aria-expanded')) return { final: 'it has no name, so what it does is not clear' };
    if (CANCELS.test(said)) return { final: 'it cancels something' };
    if (link) return LINK_DOES.test(said) ? { final: 'its words say it does something' } : null;
    if (MOVES.test(said) && !/\b(pay|order|buy|send|delete|submit)\b/i.test(said)) return null;
    if (b.hasAttribute('aria-haspopup') || b.hasAttribute('aria-expanded') || ['tab', 'option', 'gridcell', 'menuitemcheckbox', 'menuitemradio', 'combobox'].includes(b.getAttribute('role')) || b.tagName === 'SUMMARY') return null;
    if (DOES.test(said)) return { final: 'its words say it does something' };
    if (submits) return { final: 'it sends the form' };
    // Words in another language are not known here, so they are asked about, unless they are a date or a number.
    const lang = (b.closest('[lang]')?.lang || doc.documentElement.lang || 'en').toLowerCase();
    if ((!lang.startsWith('en') || /[^\u0000-\u024f\u2000-\u2bff]/.test(said)) && !/^[\d\s.,:/–-]+$/.test(said) && !b.closest('[role="grid"],table')) return { final: 'its words are in a language Mobius does not judge by itself' };
    return null;
  };
  const stop = (why) => (why.person ? no(`${called} is for the person: ${why.person}. Ask them to do it on the page, then look again.`, { person: true }) : no(`${called} was not pressed: ${why.final}. Use browser.commit for it, so the person is asked.`, { final: true }));

  // ---- showing where Mobius is ----
  const ring = (target, words, stays = false) => {
    if (document.visibilityState !== 'visible' || win !== window) return;
    document.querySelector('mobius-ring')?.remove();
    const r = target.getBoundingClientRect();
    const host = document.createElement('mobius-ring');
    host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647';
    host.setAttribute('aria-hidden', 'true');
    const root = host.attachShadow({ mode: 'closed' });
    const box = document.createElement('div'), tag = document.createElement('div');
    box.style.cssText = `position:absolute;left:${r.left - 4}px;top:${r.top - 4}px;width:${r.width + 4}px;height:${r.height + 4}px;border:2.5px solid #6b73f2;border-radius:8px;box-sizing:content-box;margin:-.5px`;
    tag.textContent = words;
    const above = r.bottom + 34 > innerHeight;
    tag.style.cssText = `position:absolute;left:${Math.max(6, Math.min(r.left, innerWidth - 220))}px;top:${above ? r.top - 36 : r.bottom + 8}px;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:#6b73f2;color:#fff;font:600 12.5px/26px system-ui,sans-serif;padding:0 11px;border-radius:13px;box-shadow:0 4px 14px rgb(50 50 120/.25)`;
    root.append(box, tag);
    document.documentElement.append(host);
    if (!stays) setTimeout(() => host.remove(), 1400);
  };

  // ---- the steps ----
  const fire = (target, type, Kind = win.Event, more = {}) => target.dispatchEvent(new Kind(type, { bubbles: true, cancelable: true, composed: true, view: Kind === win.Event ? undefined : win, ...more }));
  const press = (target) => {
    const at = target.getBoundingClientRect(), p = { clientX: at.left + at.width / 2, clientY: at.top + at.height / 2, button: 0, detail: 1 };
    const pointer = { ...p, pointerId: 1, isPrimary: true, pointerType: 'mouse' };
    for (const t of ['pointerover', 'pointerenter', 'pointermove']) fire(target, t, win.PointerEvent, pointer);
    for (const t of ['mouseover', 'mousemove']) fire(target, t, win.MouseEvent, p);
    fire(target, 'pointerdown', win.PointerEvent, { ...pointer, buttons: 1 });
    if (fire(target, 'mousedown', win.MouseEvent, { ...p, buttons: 1 })) target.focus?.({ preventScroll: true });
    fire(target, 'pointerup', win.PointerEvent, pointer);
    fire(target, 'mouseup', win.MouseEvent, p);
    target.click();
  };
  const put = (field, value) => {
    const proto = field.tagName === 'TEXTAREA' ? win.HTMLTextAreaElement : field.tagName === 'SELECT' ? win.HTMLSelectElement : win.HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(field, value);
    fire(field, 'input', win.InputEvent, { inputType: 'insertReplacementText', data: value });
    fire(field, 'change');
  };
  const usable = () => (el.disabled || el.getAttribute('aria-disabled') === 'true' ? no(`${called} cannot be used now`) : null);
  const shown = (e) => (['checkbox', 'radio', 'file'].includes(e.type) && e.getBoundingClientRect().width < 2 ? e.labels?.[0] ?? e : e);
  const bring = () => shown(el).scrollIntoView({ block: 'center', inline: 'nearest' });

  switch (ask.do) {
    // What the person is being asked about, shown where it is until they answer.
    case 'point': bring(); ring(shown(el), 'Waits for you', true); return { ok: true, what: `pointed at ${called}` };
    case 'fill': {
      const bad = usable();
      if (bad) return bad;
      const field = el.matches('input,textarea') || el.isContentEditable ? el : el.querySelector('input:not([type=hidden]),textarea,[contenteditable]');
      if (!field || ['checkbox', 'radio', 'file', 'submit', 'button', 'image', 'reset'].includes(field.type)) return no(`${called} is not something to type in`);
      if (secret(field)) return no(`${called} is for the person to type: Mobius never types passwords, codes or card numbers. Ask them to, then look again.`, { person: true });
      if (field.readOnly) return no(`${called} cannot be typed in: press it and choose from what opens`);
      bring();
      ring(field, `Typing ${clean(name, 30)}`);
      field.focus({ preventScroll: true });
      if (field.isContentEditable) {
        const all = doc.createRange(); all.selectNodeContents(field);
        const s = win.getSelection(); s.removeAllRanges(); s.addRange(all);
        if (!doc.execCommand('insertText', false, ask.text)) { field.textContent = ask.text; fire(field, 'input', win.InputEvent, { inputType: 'insertText', data: ask.text }); }
        return { ok: true, what: `${called} now holds "${clean(field.innerText)}"` };
      }
      put(field, ask.text);
      if (field.value !== ask.text) {
        const want = { date: '2027-01-31', time: '14:30', month: '2027-01', week: '2027-W05', 'datetime-local': '2027-01-31T14:30', color: '#336699', number: '12.5' }[field.type];
        if (want && !field.value) return no(`${called} did not take "${clean(ask.text)}": write it as ${want}`);
        return { ok: true, what: `${called} now holds "${clean(field.value)}", not exactly what was typed` };
      }
      return { ok: true, what: `${called} now holds "${clean(ask.text)}"` };
    }
    case 'pick': {
      const bad = usable();
      if (bad) return bad;
      if (el.tagName !== 'SELECT') return no(`${called} is not a plain list: press it, look, then press the choice`);
      const all = [...el.options], want = [].concat(ask.option).map((o) => clean(o, 300).toLowerCase());
      const found = want.map((w) => { const say = (o) => clean(o.label, 300).toLowerCase(); const same = all.filter((o) => say(o) === w); return same.length ? same : all.filter((o) => say(o).includes(w)); });
      const miss = found.findIndex((f) => f.length !== 1);
      if (miss >= 0) return no(`${found[miss].length ? `${found[miss].length} choices match` : 'there is no choice'} "${clean([].concat(ask.option)[miss])}" in ${called}. It has ${all.slice(0, 40).map((o) => `"${clean(o.label, 40)}"`).join(', ')}`);
      if (want.length > 1 && !el.multiple) return no(`${called} takes one choice`);
      if (found.some(([o]) => o.disabled)) return no('that choice cannot be used now');
      bring();
      ring(el, `Choosing ${clean(found[0][0].label, 30)}`);
      for (const o of all) o.selected = found.some(([f]) => f === o);
      fire(el, 'input'); fire(el, 'change');
      return { ok: true, what: `${called} is now "${[...el.selectedOptions].map((o) => clean(o.label)).join('", "')}"` };
    }
    case 'tick': {
      const bad = usable();
      if (bad) return bad;
      const is = () => el.checked ?? el.getAttribute('aria-checked') === 'true';
      if (el.checked === undefined && !el.hasAttribute('aria-checked')) return no(`${called} is not something to tick`);
      if (is() === ask.on) return { ok: true, what: `${called} was already ${ask.on ? 'on' : 'off'}` };
      if (ask.on && AGREES.test(name) && !ask.agreed) return stop({ final: 'it agrees to something for the person' });
      bring();
      ring(shown(el), ask.on ? 'Ticking' : 'Unticking');
      press(el);
      return is() === ask.on ? { ok: true, what: `${called} is now ${ask.on ? 'on' : 'off'}` } : no(`${called} stayed ${is() ? 'on' : 'off'}`);
    }
    case 'press': {
      const bad = usable();
      if (bad) return bad;
      if (['INPUT', 'TEXTAREA'].includes(el.tagName) && !['submit', 'button', 'image', 'reset', 'checkbox', 'radio'].includes(el.type)) { bring(); ring(el, 'Opening'); press(el); return { ok: true, what: `pressed ${called}` }; }
      if (['checkbox', 'radio'].includes(el.type) && AGREES.test(name) && !ask.agreed) return stop({ final: 'it agrees to something for the person' });
      const why = finalBy(el);
      if (why && (why.person || !ask.agreed)) return stop(why);
      bring();
      ring(shown(el), `Pressing ${clean(name, 30)}`);
      press(el);
      return { ok: true, what: `pressed ${called}` };
    }
    case 'key': {
      const target = el ?? doc.activeElement ?? doc.body;
      if (target.type === 'password' || (target.tagName === 'INPUT' && secret(target))) return no('the keyboard is in a box only the person types in', { person: true });
      const form = target.tagName === 'INPUT' ? target.form : null;
      if (ask.key === 'Enter' || ask.key === ' ') {
        const pressed = target.matches?.('button,a[href],[role="button"],input[type="submit"]') ? target : ask.key === 'Enter' && form ? form.querySelector('button:not([type]),button[type="submit"],input[type="submit"]') : null;
        const why = pressed ? finalBy(pressed) : ask.key === 'Enter' && form && !ofForm(form).looks ? { final: 'Enter sends the form' } : ask.key === 'Enter' && target.isContentEditable ? { final: 'Enter may send what is written' } : null;
        if (why && (why.person || !ask.agreed)) return no(`${ask.key === ' ' ? 'Space' : ask.key} was not pressed: ${why.person ?? why.final}. ${why.person ? 'Ask the person to do it.' : 'Use browser.commit for it, so the person is asked.'}`, why.person ? { person: true } : { final: true });
      }
      if (el) { bring(); el.focus({ preventScroll: true }); }
      const code = ask.key === ' ' ? 'Space' : ask.key, num = { Enter: 13, Escape: 27, Tab: 9, ' ': 32, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Backspace: 8, PageUp: 33, PageDown: 34, Home: 36, End: 35 }[ask.key];
      const more = { key: ask.key, code, keyCode: num, which: num };
      const goes = fire(target, 'keydown', win.KeyboardEvent, more);
      if (goes && (ask.key === 'Enter' || ask.key === ' ')) {
        if (target.matches?.('button,a[href],summary,input[type="submit"],input[type="checkbox"]')) target.click();
        else if (ask.key === 'Enter' && form) { const b = form.querySelector('button:not([type]),button[type="submit"],input[type="submit"]'); if (b) form.requestSubmit(b); else form.requestSubmit(); }
      }
      if (goes && /^(Page|Home|End)/.test(ask.key)) document.scrollingElement?.scrollBy({ top: { PageUp: -innerHeight * 0.9, PageDown: innerHeight * 0.9, Home: -1e7, End: 1e7 }[ask.key] });
      if (goes && ask.key === 'Tab') { const all = [...doc.querySelectorAll('a[href],button,input,select,textarea,[tabindex]')].filter((x) => x.tabIndex >= 0 && !x.disabled && x.getBoundingClientRect().width > 0); all[(all.indexOf(target) + 1) % all.length]?.focus(); }
      fire(target, 'keyup', win.KeyboardEvent, more);
      return { ok: true, what: `pressed ${code}` };
    }
    case 'scroll': {
      if (el) { bring(); return { ok: true, what: `${called} is in view` }; }
      const root = document.scrollingElement ?? document.documentElement;
      const before = root.scrollTop, by = { down: innerHeight * 0.85, up: -innerHeight * 0.85, top: -1e7, end: 1e7 }[ask.to];
      // What scrolls may be a part of the page, not the page.
      const inside = root.scrollHeight <= innerHeight + 2 ? [...document.querySelectorAll('*')].filter((e) => e.scrollHeight > e.clientHeight + 40 && e.clientHeight > innerHeight / 3 && /auto|scroll/.test(getComputedStyle(e).overflowY)).sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0] : null;
      const was = inside?.scrollTop;
      (inside ?? root).scrollBy({ top: by, behavior: 'instant' });
      return { ok: true, what: (inside ? inside.scrollTop === was : root.scrollTop === before) ? 'the page does not go further that way' : `scrolled ${ask.to}` };
    }
    case 'attach': {
      const bad = usable();
      if (bad) return bad;
      const field = el.type === 'file' ? el : el.querySelector('input[type="file"]') ?? (el.htmlFor ? doc.getElementById(el.htmlFor) : null);
      const files = new win.DataTransfer();
      for (const f of ask.files) files.items.add(new win.File([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], f.name, { type: f.type }));
      bring();
      ring(shown(el), `Attaching ${ask.files.length === 1 ? clean(ask.files[0].name, 30) : `${ask.files.length} files`}`);
      if (field?.type === 'file') {
        if (ask.files.length > 1 && !field.multiple) return no(`${called} takes one file`);
        field.files = files.files;
        fire(field, 'input'); fire(field, 'change');
      } else for (const t of ['dragenter', 'dragover', 'drop']) fire(el, t, win.DragEvent, { dataTransfer: files });
      return { ok: true, what: `gave ${called} ${ask.files.map((f) => `"${clean(f.name, 60)}"`).join(', ')}` };
    }
    default: return no('that is not a step');
  }
})

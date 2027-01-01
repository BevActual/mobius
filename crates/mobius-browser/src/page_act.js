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
  // Only what is known to move about, look or open something is pressed without asking. Every other name is final: a list
  // of the words that do something is never whole.
  const DOES = /\b(send|submit|pay|purchase|buy|order|check.?out|delete|remove|erase|uninstall|install|transfer|confirm|sign|publish|post|share|reply|forward|accept|approve|format|reset|empty|discard|wipe|donate|subscribe|unsubscribe|book|reserve|invite|apply|withdraw|deactivate|save|update|register|enrol|enroll|finish|complete|bid|vote|report|block|agree|authori[sz]e|allow|grant|renew|upgrade|redeem|claim|sell|trade|charge|archive|follow|log.?out|sign.?out|turn o(n|ff)|close (my |your |this |the )?account)\b/i;
  /** In what only shows something, "order" or "report" is a thing and not an act. */
  const BUT_DOES = /\b(and|then|pay|buy|purchase|send|delete|remove|submit|confirm|accept|agree|approve|sign|transfer|donate|subscribe|unsubscribe|place|save|publish|apply|install|cancel|withdraw|everyone|public)\b|[&+$€£¥]/i;
  const LOOKS = /^(search|find|filter|filters|sort|show|view|see|read|expand|collapse|edit|next|previous|prev)\b.{0,60}$/i;
  const THING = '(?:the |this |a |an |your |my )?(?:main |date |time |side |navigation |more |image |photo )?(?:menu|dialog|window|pop-?up|panel|banner|search|filters?|tab|details|message|notification|notice|options|calendar|picker|map|list|gallery|image|photo|picture|video|preview|sidebar|drawer|navigation|description|results)';
  const MOVES = new RegExp(`^(?:${[
    'back(?: to .{1,40})?', 'go back(?: to .{1,40})?', 'go to (?:the )?(?:next|previous|first|last)? ?(?:page|slide|step|month|week|day|top|results|cart|basket|bag|home ?page)',
    'menu', 'details', 'less', `more(?: (?:details|options|info|information|filters|results|photos|reviews|dates|times))?`, 'load more.{0,30}', 'learn more.{0,40}',
    `(?:open|close|hide)(?: ${THING})?`, 'open in (?:a )?new (?:tab|window)', 'cancel', 'cancel (?:and go back|editing)',
    '(?:apply|clear|reset)(?: all)? filters?', 'clear (?:the )?search', 'skip', 'skip (?:for now|intro|this step|to (?:the )?(?:main )?content)',
    '(?:choose|select|pick)(?: (?:a |an |the |your |all )?(?:dates?|times?|seats?|size|colou?r|files?|photos?|images?|options?|rooms?|flights?|language|country|quantity|location|store|all|none))?',
    '(?:play|pause|mute|unmute)(?: (?:video|audio|trailer|sound|music|slideshow))?', 'sign ?in', 'log ?in', 'add to (?:cart|basket|bag|list|wish ?list|favou?rites)', 'x',
  ].join('|')})$`, 'i');
  /** They go on with whatever is asked: fine on a plain page, final in a box that asks something or beside what was filled in. */
  const GOES_ON = /^(go|continue(?: (?:reading|shopping|browsing|to (?:the )?(?:next step|results|cart|basket|bag|site|checkout)))?)$/i;
  const DATE = /^(?:[\s.,:/–-]|\d+(?!\d)(?:st|nd|rd|th)?|(?:jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec|january|february|march|april|august|september|october|november|december|mon|tues?|wed|thu(?:rs)?|fri|sat|sun|monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow|am|pm)(?![a-z]))+$/i;
  const SIGN = /^[×✕✖<>‹›«»←→↑↓▲▼▶◀❮❯+−–…⋯⋮☰-]+$/;
  const LINK_DOES = /^(yes|ok|delete|remove|erase|unsubscribe|confirm|pay\b(?! gap)|make (a )?payment|place|buy now|cancel .|withdraw|deactivate|accept|approve|send|agree|authori[sz]e|allow|grant|redeem|claim|renew|log ?out|sign ?out|turn o(n|ff)|stop .|leave .|follow$|start .*(trial|subscription)|close (my |your |this |the )?account)\b/i;
  const LINK_TO = /(^|[/?&=_-])(delete|remove|unsubscribe|log-?out|sign-?out|confirm|approve|deactivate)($|[/?&=._-])/i;
  const AGREES = /\b(agree|accept|consent|terms|conditions|authori[sz]e|certify|confirm|declare|acknowledge|waive)\b/i;
  const TEXT = ['text', 'search', 'email', 'tel', 'url', 'number'];
  const secrets = (root) => [...root.querySelectorAll('input')].filter((i) => i.type !== 'hidden' && secret(i));
  /** A box that looks something up, where Enter and its button only show what was found. */
  const searches = (i) => i.type === 'search' || i.getAttribute('role') === 'searchbox' || !!i.closest('[role="search"],search') || /^(q|query|search)$/i.test(i.name ?? '') || /^(search|find|filter)\b/i.test(nameOf(i));
  const ofForm = (form) => {
    const boxes = [...form.elements].filter((i) => i.tagName === 'TEXTAREA' || (i.tagName === 'INPUT' && [...TEXT, 'file'].includes(i.type)));
    return { pays: secrets(form).some((i) => i.type !== 'password'), signs: secrets(form).some((i) => i.type === 'password'), looks: form.matches('[role="search"],[role="search"] *,search *') || (boxes.length === 1 && searches(boxes[0])) };
  };
  const up = (e) => e.parentElement ?? e.getRootNode().host ?? null;
  /** The box over the page a thing is in, also one the page does not call a dialog. */
  const DIALOG = 'dialog,[role="dialog"],[role="alertdialog"],[aria-modal="true"]';
  const boxOf = (b) => {
    for (let e = b; e; e = up(e)) {
      if (e.matches(DIALOG)) return e;
      // Not the page itself, which some apps lay out the same way.
      if (e !== b && win.getComputedStyle(e).position === 'fixed') { const long = asked(e).length; if (long < 600 || long < doc.body.innerText.length / 2) return e; }
    }
    return null;
  };
  /** What a box over the page says, without its buttons. */
  const asked = (box) => { let t = ''; const walk = (n) => { if (n.nodeType === 3) t += ` ${n.data}`; else if (n.nodeType !== 1 || !n.matches('button,a,[role="button"],script,style')) for (const c of (n.shadowRoot ?? n).childNodes) walk(c); }; walk(box); return t; };
  const filledIn = (b) => [...doc.querySelectorAll('input,textarea,select')].some((i) => (i.tagName !== 'INPUT' || TEXT.includes(i.type)) && i.value && !searches(i) && (!b.form || !i.form || i.form === b.form) && i.getBoundingClientRect().width > 1);
  /** Why pressing this can't be taken back, or null. */
  const finalBy = (b) => {
    const said = clean(nameOf(b), 200), seen = clean(b.innerText, 200);
    const words = said.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/[’]/g, "'");
    const role = b.getAttribute('role'), form = b.form ?? null, box = boxOf(b);
    const submits = form && ((b.tagName === 'BUTTON' && b.type === 'submit') || (b.tagName === 'INPUT' && ['submit', 'image'].includes(b.type)));
    const acts = { final: 'its words say it does something' };
    if (submits) {
      const f = ofForm(form);
      if (f.signs) return { person: 'it signs in' };
      if (f.pays) return { final: 'its form holds payment or personal details' };
      if (f.looks && (!DOES.test(said) || /^(submit|go|ok)$/i.test(words))) return null;
    }
    const opens = (b.hasAttribute('aria-haspopup') && b.getAttribute('aria-haspopup') !== 'false') || b.hasAttribute('aria-expanded') || ['tab', 'option', 'gridcell', 'menuitemcheckbox', 'menuitemradio', 'combobox'].includes(role) || b.tagName === 'SUMMARY';
    if (!said) return opens ? null : { final: 'it has no name, so what it does is not clear' };
    const href = b.tagName === 'A' ? b.getAttribute('href') : null;
    // A link goes somewhere. One in a box over the page, or drawn as a button, is judged as a button.
    if (href && !/^(#?$|javascript:)/i.test(href.trim()) && role !== 'button' && !box?.matches(DIALOG)) return LINK_DOES.test(words) || LINK_TO.test(href) || (box && GOES_ON.test(words)) ? acts : null;
    if (b.getAttribute('role') === 'switch') return { final: 'a switch takes effect at once' };
    const looks = LOOKS.exec(words);
    if (looks && !BUT_DOES.test(said) && !BUT_DOES.test(seen)) return null;
    // What is seen on it counts beside the name it gives itself.
    const moves = MOVES.test(words);
    if (DOES.test(seen) && !moves) return acts;
    if (moves) {
      const verb = /^(cancel|close)/i.exec(words)?.[1];
      return verb && box && new RegExp(`\\b${verb}`, 'i').test(asked(box)) ? { final: `the box it is in asks whether to ${verb.toLowerCase()} something` } : null;
    }
    if (GOES_ON.test(words)) return submits ? { final: 'it sends the form' } : box ? { final: 'it says yes to what the box over the page asks' } : filledIn(b) ? { final: 'it goes on with what was filled in' } : null;
    if (DOES.test(said)) return acts;
    if (submits) return { final: 'it sends the form' };
    if (opens || DATE.test(said) || SIGN.test(said)) return null;
    // A row of a list opens what it shows.
    if (!box && b.matches('tr,li,article,[role="row"],[role="listitem"],[role="treeitem"]')) return null;
    return { final: 'what it does is not clear from its words' };
  };
  /** Why ticking this is not Mobius's to do, or null. */
  const agreesBy = (e, on) => (e.getAttribute('role') === 'switch' ? { final: 'a switch takes effect at once' } : on && AGREES.test(nameOf(e)) ? { final: 'it agrees to something for the person' } : null);
  const isTick = (e) => ['checkbox', 'radio'].includes(e.type) || (e.hasAttribute?.('aria-checked') && !/^menuitem/.test(e.getAttribute('role') ?? ''));
  const isOn = (e) => e.checked ?? e.getAttribute('aria-checked') === 'true';
  /** Why a key can't be pressed there without asking, or null. */
  const finalKey = (target, key) => {
    if (key !== 'Enter' && key !== ' ') return null;
    if (isTick(target)) return agreesBy(target, !isOn(target));
    const text = target.isContentEditable || target.tagName === 'TEXTAREA' || (target.tagName === 'INPUT' && !['submit', 'button', 'image', 'reset', 'file', 'range', 'color'].includes(target.type));
    if (text) {
      if (key === ' ') return null;
      if (!target.isContentEditable && searches(target) && (!target.form || !(ofForm(target.form).pays || ofForm(target.form).signs))) return null;
      // A list that is open with a choice marked: Enter takes that choice.
      if (target.getAttribute('aria-expanded') === 'true' && target.getAttribute('aria-activedescendant')) return null;
      const button = target.form?.querySelector('button:not([type]),button[type="submit"],input[type="submit"]');
      const why = button && finalBy(button);
      return why?.person ? why : { final: 'Enter may send what is written' };
    }
    if (target === doc.body || target === doc.documentElement) return key === 'Enter' && doc.querySelector('dialog[open],[role="dialog"],[role="alertdialog"],[aria-modal="true"]') ? { final: 'Enter may say yes to what the box over the page asks' } : null;
    return target.tagName === 'SELECT' ? null : finalBy(target);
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
      const why = agreesBy(el, ask.on);
      if (why && !ask.agreed) return stop(why);
      bring();
      ring(shown(el), ask.on ? 'Ticking' : 'Unticking');
      press(el);
      return is() === ask.on ? { ok: true, what: `${called} is now ${ask.on ? 'on' : 'off'}` } : no(`${called} stayed ${is() ? 'on' : 'off'}`);
    }
    case 'press': {
      const bad = usable();
      if (bad) return bad;
      if (['INPUT', 'TEXTAREA'].includes(el.tagName) && !['submit', 'button', 'image', 'reset', 'checkbox', 'radio'].includes(el.type)) { bring(); ring(el, 'Opening'); press(el); return { ok: true, what: `pressed ${called}` }; }
      const why = isTick(el) ? agreesBy(el, true) : finalBy(el);
      if (why && (why.person || !ask.agreed)) return stop(why);
      bring();
      ring(shown(el), `Pressing ${clean(name, 30)}`);
      press(el);
      return { ok: true, what: `pressed ${called}` };
    }
    case 'key': {
let target = el ?? doc.activeElement ?? doc.body;
      while (!el && target.shadowRoot?.activeElement) target = target.shadowRoot.activeElement;
      if (target.type === 'password' || (target.tagName === 'INPUT' && secret(target))) return no('the keyboard is in a box only the person types in', { person: true });
      const form = target.tagName === 'INPUT' ? target.form : null;
      const why = finalKey(target, ask.key);
      if (why && (why.person || !ask.agreed)) return no(`${ask.key === ' ' ? 'Space' : ask.key} was not pressed: ${why.person ?? why.final}. ${why.person ? 'Ask the person to do it.' : 'Use browser.commit for it, so the person is asked.'}`, why.person ? { person: true } : { final: true });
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

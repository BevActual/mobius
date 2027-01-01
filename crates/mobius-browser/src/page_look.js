// What a page holds, as a person sees it: its words in order, and each thing that can be used with a number, its kind, its
// name and what it holds now. Runs in Mobius's own world of the page (Engine::eval), so the page's scripts see nothing of
// it. A thing keeps its number for as long as the page is open. What is secret is never read: only whether it is filled.
((ask) => {
  const kept = globalThis.__mobiusThings ?? (globalThis.__mobiusThings = { next: 1, of: new WeakMap(), by: new Map() });
  const clean = (s, most = 120) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > most ? `${t.slice(0, most - 1)}…` : t; };
  const SECRET = /pass(word|code|phrase)|card.?(number|no\b)|\bcv[cv]2?\b|security.?code|one.?time|\botp\b|verification.?code|\bpin\b|social.?security|\bssn\b|\biban\b/i;
  const secret = (el) => el.type === 'password' || /(^|\s)(cc-|one-time-code|current-password|new-password)/.test(el.autocomplete ?? '') || SECRET.test(`${el.name ?? ''} ${el.id ?? ''} ${el.placeholder ?? ''} ${nameOf(el)}`);

  const inner = (el) => {
    let out = '';
    const walk = (n) => {
      if (n.nodeType === 3) out += n.data;
      else if (n.nodeType === 1 && !['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'INPUT', 'SELECT', 'TEXTAREA'].includes(n.tagName)) {
        if (n.tagName === 'IMG') out += ` ${n.alt} `;
        else if (n.getAttribute('aria-hidden') !== 'true') { for (const c of (n.shadowRoot ?? n).childNodes) walk(c); if (!['B', 'SPAN', 'I', 'EM', 'STRONG', 'A'].includes(n.tagName)) out += ' '; }
      }
    };
    walk(el);
    return out;
  };
  const nameOf = (el) => {
    const by = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean).map((id) => el.getRootNode().getElementById?.(id)).filter(Boolean).map(inner).join(' ');
    const labels = [...(el.labels ?? [])].map(inner).join(' ');
    const button = el.tagName === 'INPUT' && ['submit', 'button', 'reset'].includes(el.type) ? el.value || (el.type === 'submit' ? 'Submit' : '') : '';
    const field = ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable;
    return [by, el.getAttribute('aria-label'), labels, button, field ? '' : inner(el), el.alt, el.placeholder, el.title, el.getAttribute('aria-placeholder'), el.getAttribute('data-placeholder'), field ? el.name : ''].map((s) => clean(s)).find(Boolean) ?? '';
  };

  kept.tell = { nameOf, secret };

  const ROLES = { button: 'button', link: 'link', checkbox: 'checkbox', switch: 'switch', radio: 'choice', tab: 'tab', menuitem: 'menu item', menuitemcheckbox: 'menu item', menuitemradio: 'menu item', option: 'option', combobox: 'list', listbox: 'list', textbox: 'text box', searchbox: 'text box', spinbutton: 'text box', slider: 'slider', gridcell: 'cell' };
  const kindOf = (el) => {
    const t = el.tagName;
    if (t === 'INPUT') {
      if (el.type === 'hidden') return null;
      return { checkbox: el.getAttribute('role') === 'switch' ? 'switch' : 'checkbox', radio: 'choice', file: 'file box', submit: 'button', button: 'button', reset: 'button', image: 'button', range: 'slider', color: 'colour', date: 'date box', time: 'time box', month: 'month box', week: 'week box', 'datetime-local': 'date and time box' }[el.type] ?? (el.list || el.getAttribute('role') === 'combobox' ? 'text box with a list' : 'text box');
    }
    if (t === 'TEXTAREA') return 'text box';
    if (t === 'SELECT') return 'list';
    const role = ROLES[(el.getAttribute('role') ?? '').split(' ')[0]];
    if (role && (role !== 'cell' || el.tabIndex >= 0 || el.onclick)) return role;
    if (el.isContentEditable && !el.parentElement?.isContentEditable) return 'text box';
    if (t === 'BUTTON' || t === 'SUMMARY') return 'button';
    if (t === 'A' && el.hasAttribute('href')) return 'link';
    if (el.hasAttribute('onclick') || (el.hasAttribute('tabindex') && el.tabIndex >= 0 && t !== 'DIALOG' && !el.getAttribute('role'))) return 'button';
    return null;
  };
  const shows = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.01; };
  /** Where a thing is seen: a ticked box drawn by its label is seen there. */
  const seenAs = (el) => {
    if (shows(el)) return el;
    return ['checkbox', 'radio', 'file'].includes(el.type) ? [...(el.labels ?? [])].find(shows) ?? null : null;
  };
  const holds = (el, kind) => {
    const say = [];
    if (kind === 'file box') say.push(el.files?.length ? `holds ${[...el.files].map((f) => `"${clean(f.name, 60)}"`).join(', ')}` : 'empty', ...(el.multiple ? ['takes several'] : []), ...(el.accept ? [`takes ${clean(el.accept, 60)}`] : []));
    else if (el.tagName === 'SELECT') {
      const all = [...el.options].filter((o) => !o.hidden);
      say.push(`= ${[...el.selectedOptions].map((o) => `"${clean(o.label, 60)}"`).join(', ') || 'nothing'}`);
      say.push(`of ${all.slice(0, 15).map((o) => `"${clean(o.label, 40)}"`).join(', ')}${all.length > 15 ? ` and ${all.length - 15} more` : ''}`);
      if (el.multiple) say.push('takes several');
    } else if (['checkbox', 'switch', 'choice'].includes(kind) || el.hasAttribute('aria-checked')) say.push((el.checked ?? el.getAttribute('aria-checked') === 'true') ? 'on' : 'off');
    else if (/box|slider|colour/.test(kind) || el.isContentEditable) {
      const value = el.value ?? el.getAttribute('aria-valuetext') ?? el.getAttribute('aria-valuenow') ?? (el.isContentEditable ? inner(el) : '');
      say.push(!clean(value) ? 'empty' : secret(el) ? 'filled, kept from Mobius' : `= "${clean(value, 200)}"`);
      if (secret(el)) say.push('for the person to type');
      if (el.min || el.max) say.push(`from ${clean(el.min, 20) || 'any'} to ${clean(el.max, 20) || 'any'}`);
    }
    if (el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-current')) say.push('chosen');
    if (el.hasAttribute('aria-expanded')) say.push(el.getAttribute('aria-expanded') === 'true' ? 'open' : 'closed');
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') say.push('cannot be used now');
    else if (el.readOnly) say.push('cannot be changed');
    if (el.required || el.getAttribute('aria-required') === 'true') say.push('needed');
    if (el.getAttribute('aria-invalid') === 'true' || (el.value && el.validity && !el.validity.valid)) say.push(`not accepted${!secret(el) && el.validationMessage ? `: ${clean(el.validationMessage, 100)}` : ''}`);
    return say.join(', ');
  };

  const lines = [], marks = [], covers = [];
  // `quiet`: inside a thing whose name already says its words, only the things in it are listed.
  let words = '', quiet = 0;
  const say = () => { const t = clean(words, 600); words = ''; if (t && !quiet) lines.push(t); };
  const number = (el) => { let n = kept.of.get(el); if (!n) { n = kept.next++; kept.of.set(el, n); kept.by.set(n, new WeakRef(el)); } return n; };
  const walk = (node, dx, dy, view) => {
    if (node.nodeType === 3) { words += node.data; return; }
    if (node.nodeType !== 1) return;
    const el = node, t = el.tagName;
    if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'OPTION', 'MOBIUS-RING'].includes(t) || el.inert) return;
    const style = getComputedStyle(el);
    if (style.display === 'none') { if (t !== 'INPUT' || !seenAs(el)) return; }
    const kind = kindOf(el);
    const at = kind ? seenAs(el) : null;
    if (kind && at) {
      say();
      const r = at.getBoundingClientRect(), n = number(el);
      const box = [r.left + dx, r.top + dy, r.width, r.height].map(Math.round);
      const inView = box[1] + box[3] > 0 && box[1] < view.h && box[0] + box[2] > 0 && box[0] < view.w;
      const more = holds(el, kind);
      lines.push(`[${n}] ${kind} "${nameOf(el)}"${more ? ` ${more}` : ''}`);
      if (inView) { marks.push([n, ...box]); if (el.value && secret(el)) covers.push(box); }
      // What a list, or a row that can be pressed, holds is its own. A field's inside is not read twice.
      if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(t) && !el.isContentEditable) {
        quiet++;
        for (const c of (el.shadowRoot ?? el).childNodes) walk(c, dx, dy, view);
        say();
        quiet--;
      }
      return;
    }
    if (t === 'IFRAME' || t === 'FRAME') {
      if (!shows(el)) return;
      say();
      const r = el.getBoundingClientRect();
      let inside = null;
      try { inside = el.contentDocument; } catch { /* another site's */ }
      if (inside?.body) { lines.push(`(a page inside this one${el.title ? `: ${clean(el.title)}` : ''})`); walk(inside.body, dx + r.left + el.clientLeft, dy + r.top + el.clientTop, view); say(); lines.push('(end of the page inside)'); }
      else { let from = ''; try { from = new URL(el.src).host; } catch { /* no address */ } lines.push(`(a page inside this one${from ? ` from ${clean(from, 80)}` : ''}, which Mobius can't see into)`); }
      return;
    }
    if (t === 'IMG') { if (shows(el) && el.alt) words += ` (picture: ${clean(el.alt)}) `; return; }
    if (t === 'CANVAS' && shows(el) && el.width > 80) { say(); lines.push(`(something drawn${el.getAttribute('aria-label') ? `: ${clean(el.getAttribute('aria-label'))}` : ''}: take a picture to see it)`); return; }
    const block = !/^(inline|contents)/.test(style.display) || t === 'BR';
    const head = /^H[1-6]$/.test(t) || el.getAttribute('role') === 'heading';
    if (block || head) say();
    if (t === 'SLOT' && el.assignedNodes().length) { for (const c of el.assignedNodes()) walk(c, dx, dy, view); return; }
    if (head && !el.querySelector('a[href],button,input')) { const title = clean(inner(el), 200); if (title && shows(el)) lines.push(`# ${title}`); return; }
    const hidden = style.visibility === 'hidden';
    const before = words;
    for (const c of (el.shadowRoot ?? el).childNodes) if (!hidden || c.nodeType === 1) walk(c, dx, dy, view);
    if (hidden && words !== before) words = before;
    if (t === 'TD' || t === 'TH') words += ' | ';
    else if (block || head) say();
  };

  // An address can carry what a badly made form sent with it.
  const address = () => {
    const at = new URL(location.href);
    for (const key of [...at.searchParams.keys()]) if (SECRET.test(key) || /^(token|secret|sid|session|key|auth)/i.test(key)) at.searchParams.set(key, 'kept-from-Mobius');
    return at.href;
  };

  document.querySelector('mobius-ring')?.remove();
  const view = { w: innerWidth, h: innerHeight };
  const over = [...document.querySelectorAll('dialog[open],[role="dialog"][aria-modal="true"],[role="alertdialog"]')].filter((d) => shows(d) && (d.tagName !== 'DIALOG' || d.matches(':modal') || d.getAttribute('aria-modal') === 'true')).pop();
  walk(over ?? document.body ?? document.documentElement, 0, 0, view);
  say();
  // Forget what is gone, so a page that keeps making things anew does not fill up.
  for (const [n, ref] of kept.by) if (!ref.deref()?.isConnected) kept.by.delete(n);

  const first = Math.max(0, Math.min(ask.from ?? 0, lines.length));
  let left = ask.most, last = first;
  while (last < lines.length && left - lines[last].length - 1 >= 0) left -= lines[last++].length + 1;
  const root = document.scrollingElement ?? document.documentElement;
  return { url: address(), title: clean(document.title, 200), over: over ? nameOf(over) || clean(over.querySelector('h1,h2,h3')?.textContent) || 'a box' : null, lines: lines.slice(first, last), next: last < lines.length ? last : null, all: lines.length,
    top: Math.round(root.scrollTop), height: Math.round(root.scrollHeight), view: [view.w, view.h], marks, covers };
})

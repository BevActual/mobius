// Closes the empty boxes that adverts leave in a page (ad_hide.rs). Runs in Mobius's own world of the page: it sees the
// page's elements, and the page's scripts do not see it. Answers with the class and id names it has not told before.
(async (host, hide, wait) => {
  if (location.hostname !== host) return null;
  const kept = (globalThis.mobiusAdHide ??= { sheet: new CSSStyleSheet(), had: new Set(), told: new Set() });
  const add = (selectors) => {
    for (const selector of selectors) {
      if (kept.had.has(selector)) continue;
      kept.had.add(selector);
      // One rule each: a selector this engine does not know loses its own rule only.
      try { kept.sheet.insertRule(`${selector} { display: none !important; }`, kept.sheet.cssRules.length); } catch { /* not a selector here */ }
    }
    // A page that sets its own sheets anew leaves ours out.
    if (![...document.adoptedStyleSheets].includes(kept.sheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, kept.sheet];
  };
  add(hide);
  if (wait && document.readyState === 'loading') {
    await new Promise((done) => { document.addEventListener('DOMContentLoaded', done, { once: true }); setTimeout(done, 5000); });
  }
  const names = [];
  const tell = (name) => {
    if (!name || name.length > 200 || names.length >= 5000 || kept.told.has(name)) return;
    kept.told.add(name);
    names.push(name);
  };
  let looked = 0;
  for (const el of document.querySelectorAll('[class], [id]')) {
    if (++looked > 50000) break;
    for (const name of el.classList) tell(`.${name}`);
    // (As written: a form with a field called "id" answers with the field.)
    const id = el.getAttribute('id');
    if (id) tell(`#${id}`);
  }
  return names;
})

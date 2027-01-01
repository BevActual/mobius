/**
 * A form as one HTML file that works anywhere: opened from a mail, a USB stick or any web host, with no server. The
 * person fills it in, and Send saves their answers as a small `.json` file to send back; Forms' "Bring in answers"
 * adds it as a row. Files they attach travel inside it. The page follows the form's own branching and checks.
 */
import type { Form } from './forms-format';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** The page's script, plain ES2017 so it runs in any browser. It reads the form from the JSON block above it. */
const SCRIPT = String.raw`
(function () {
  var data = JSON.parse(document.getElementById('form-data').textContent);
  var form = data.form, title = data.title;
  var answers = {}, files = {};
  var root = document.getElementById('questions');
  // A shuffling question keeps one order for this person.
  var orders = {};
  function orderOf(q, opts) {
    if (!q.shuffle) return opts;
    if (!orders[q.id]) { var a = opts.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } orders[q.id] = a; }
    return orders[q.id];
  }
  // The same checks as forms-format.ts checkProblem.
  function checkOf(q, v) {
    var c = q.check; if (!c) return '';
    var t = String(v).trim(), say = function (plain) { return c.message || plain; };
    if (c.kind === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) ? '' : say('This needs an email address.');
    if (c.kind === 'link') return /^(https?:\/\/)?[^\s\/.]+(\.[^\s\/.]+)+(\/\S*)?$/i.test(t) ? '' : say('This needs a web address.');
    if (c.kind === 'length') {
      var n = Array.from(t).length;
      if (c.min != null && n < c.min) return say('This needs at least ' + c.min + ' characters.');
      if (c.max != null && n > c.max) return say('This can have at most ' + c.max + ' characters.');
      return '';
    }
    if (c.kind === 'range') {
      var x = Number(t);
      if (!isFinite(x)) return '';
      if ((c.min != null && x < c.min) || (c.max != null && x > c.max)) return say(c.min != null && c.max != null ? 'Give a number from ' + c.min + ' to ' + c.max + '.' : c.min != null ? 'Give a number of at least ' + c.min + '.' : 'Give a number of at most ' + c.max + '.');
      return '';
    }
    if (c.kind === 'pattern') {
      var re; try { re = new RegExp('^(?:' + (c.pattern || '') + ')$', 'u'); } catch (e) { return ''; }
      return re.test(t) ? '' : say('This answer is not in the form asked for.');
    }
    return '';
  }
  var at = {}; form.questions.forEach(function (q, i) { at[q.id] = i; });
  function path() {
    var out = [], i = 0;
    while (i < form.questions.length) {
      var q = form.questions[i]; out.push(q);
      var a = answers[q.id], to = typeof a === 'string' && q.go ? q.go[a] : undefined;
      if (to === 'end') break;
      var j = to !== undefined ? at[to] : undefined;
      i = j !== undefined && j > i ? j : i + 1;
    }
    return out;
  }
  function filled(v) { return Array.isArray(v) ? v.length > 0 : !!(v && String(v).trim()); }
  function ends(q) { var lo = q.min == null ? 1 : q.min, hi = q.max == null ? 5 : q.max; return hi > lo && hi - lo <= 10 ? [lo, hi] : [1, 5]; }
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    for (var k in attrs || {}) { if (k === 'text') e.textContent = attrs[k]; else e.setAttribute(k, attrs[k]); }
    (kids || []).forEach(function (c) { if (c) e.appendChild(c); });
    return e;
  }
  function when(t) {
    var d = new Date(+t.slice(0, 4), +t.slice(5, 7) - 1, +t.slice(8, 10), +t.slice(11, 13), +t.slice(14, 16));
    return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) + ', ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }
  function field(q) {
    var name = 'a-' + q.id;
    if (q.kind === 'rank') {
      var order = answers[q.id] || (q.choices || []).slice();
      var list = el('ol', { class: 'rank', 'aria-labelledby': 't-' + q.id });
      order.forEach(function (c, i) {
        var up = el('button', { type: 'button', 'aria-label': 'Move ' + c + ' up', text: '\u2191' });
        var down = el('button', { type: 'button', 'aria-label': 'Move ' + c + ' down', text: '\u2193' });
        up.disabled = i === 0; down.disabled = i === order.length - 1;
        function move(by) { var next = order.slice(); next.splice(i, 1); next.splice(i + by, 0, c); answers[q.id] = next; draw(); }
        up.onclick = function () { move(-1); }; down.onclick = function () { move(1); };
        list.appendChild(el('li', {}, [el('span', { text: c }), up, down]));
      });
      return list;
    }
    if (q.kind === 'times') {
      var grid = el('div', { class: 'times', role: 'group', 'aria-labelledby': 't-' + q.id });
      (q.choices || []).forEach(function (t, i) {
        var cur = answers[q.id] || [];
        var say = cur.indexOf(t) >= 0 ? 'yes' : cur.indexOf(t + '?') >= 0 ? 'maybe' : 'no';
        var row = el('div', { class: 'time', role: 'radiogroup', 'aria-label': when(t) }, [el('span', { class: 'when', text: when(t) })]);
        [['yes', 'Yes'], ['maybe', 'If need be'], ['no', 'No']].forEach(function (o) {
          var input = el('input', { type: 'radio', name: name + '-' + i, value: o[0] });
          input.checked = say === o[0];
          input.onchange = function () {
            var rest = (answers[q.id] || []).filter(function (a) { return a !== t && a !== t + '?'; });
            if (o[0] === 'yes') rest.push(t); else if (o[0] === 'maybe') rest.push(t + '?');
            answers[q.id] = (q.choices || []).reduce(function (acc, x) { return acc.concat(rest.filter(function (a) { return a === x || a === x + '?'; })); }, []);
          };
          row.appendChild(el('label', {}, [input, el('span', { text: o[1] })]));
        });
        grid.appendChild(row);
      });
      return grid;
    }
    if (q.kind === 'long') { var t = el('textarea', { rows: '4', name: name, 'aria-labelledby': 't-' + q.id }); t.value = answers[q.id] || ''; t.oninput = function () { answers[q.id] = t.value; }; return t; }
    if (q.kind === 'one' || q.kind === 'yesno' || q.kind === 'many') {
      var opts = q.kind === 'yesno' ? ['Yes', 'No'] : (q.choices || []);
      var box = el('div', { class: 'choices', role: q.kind === 'many' ? 'group' : 'radiogroup', 'aria-labelledby': 't-' + q.id });
      orderOf(q, opts).forEach(function (o) {
        var input = el('input', { type: q.kind === 'many' ? 'checkbox' : 'radio', name: name, value: o });
        var cur = answers[q.id];
        input.checked = q.kind === 'many' ? (cur || []).indexOf(o) >= 0 : cur === o;
        input.onchange = function () {
          if (q.kind === 'many') { var list = (answers[q.id] || []).filter(function (x) { return x !== o; }); if (input.checked) list.push(o); answers[q.id] = opts.filter(function (x) { return list.indexOf(x) >= 0; }); }
          else { answers[q.id] = o; draw(); }
        };
        box.appendChild(el('label', { class: 'choice' }, [input, el('span', { text: o })]));
      });
      return box;
    }
    if (q.kind === 'scale') {
      var e2 = ends(q), row = el('div', { class: 'scale', role: 'radiogroup', 'aria-labelledby': 't-' + q.id });
      if (q.low) row.appendChild(el('span', { class: 'end', text: q.low }));
      for (var n = e2[0]; n <= e2[1]; n++) (function (n) {
        var input = el('input', { type: 'radio', name: name, value: String(n) });
        input.checked = answers[q.id] === String(n);
        input.onchange = function () { answers[q.id] = String(n); };
        row.appendChild(el('label', { class: 'step' }, [input, el('span', { text: String(n) })]));
      })(n);
      if (q.high) row.appendChild(el('span', { class: 'end', text: q.high }));
      return row;
    }
    if (q.kind === 'file') {
      var f = el('input', { type: 'file', name: name, 'aria-labelledby': 't-' + q.id });
      f.onchange = function () {
        var file = f.files && f.files[0];
        if (!file) { delete answers[q.id]; delete files[q.id]; return; }
        if (file.size > 10 * 1024 * 1024) { alertIn(q.id, 'Files can be 10 MB at most.'); f.value = ''; return; }
        var r = new FileReader();
        r.onload = function () { answers[q.id] = file.name; files[q.id] = { name: file.name, data: String(r.result).split(',')[1] || '' }; };
        r.readAsDataURL(file);
      };
      return f;
    }
    var input = el('input', { type: q.kind === 'date' ? 'date' : q.kind === 'number' ? 'number' : 'text', name: name, 'aria-labelledby': 't-' + q.id });
    if (q.kind === 'number') input.setAttribute('step', 'any');
    input.value = answers[q.id] || '';
    input.oninput = function () { answers[q.id] = input.value; };
    return input;
  }
  function alertIn(id, words) { var p = document.getElementById('p-' + id); if (p) p.textContent = words; }
  function draw() {
    root.textContent = '';
    path().forEach(function (q) {
      if (q.kind === 'section') { root.appendChild(el('h2', { class: 'section', text: q.title })); if (q.help) root.appendChild(el('p', { class: 'help', text: q.help })); return; }
      var head = el('div', { class: 'q-title', id: 't-' + q.id, text: q.title + (q.required ? ' *' : '') });
      root.appendChild(el('fieldset', { class: 'q', id: 'q-' + q.id }, [head, q.help ? el('p', { class: 'help', text: q.help }) : null, field(q), el('p', { class: 'problem', id: 'p-' + q.id, role: 'alert' })]));
    });
  }
  document.getElementById('send').onclick = function () {
    var bad = 0, shown = path();
    shown.forEach(function (q) {
      if (q.kind === 'section') return;
      // A ranking left as it came is still an answer: that order.
      if (q.kind === 'rank' && !filled(answers[q.id])) answers[q.id] = (q.choices || []).slice();
      var v = answers[q.id], words = '';
      if (!filled(v)) { if (q.required) words = 'This question needs an answer.'; }
      else if (q.kind === 'number' && !isFinite(Number(String(v).trim()))) words = 'This needs a number.';
      else if (typeof v === 'string') words = checkOf(q, v);
      alertIn(q.id, words); if (words) bad++;
    });
    if (bad) { var first = document.querySelector('.problem:not(:empty)'); if (first) first.parentNode.scrollIntoView({ block: 'center' }); return; }
    var met = {}; shown.forEach(function (q) { met[q.id] = true; });
    var keep = {}, keepFiles = {};
    for (var k in answers) if (met[k] && filled(answers[k])) keep[k] = answers[k];
    for (var k2 in files) if (met[k2] && keep[k2]) keepFiles[k2] = files[k2];
    var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    var when = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
    var out = { mobiusForm: 1, form: title, submitted: when, answers: keep };
    if (Object.keys(keepFiles).length) out.files = keepFiles;
    var blob = new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (title + ' answer ' + when.replace(/[: ]/g, '-')).replace(/[\\/?%*|"<>]/g, '_') + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    document.getElementById('form').hidden = true;
    document.getElementById('done').hidden = false;
  };
  draw();
})();
`;

/** The whole page. Nothing in it reaches the network: no fonts, no scripts, no pictures from elsewhere. */
export function formPage(title: string, form: Form): string {
  const json = JSON.stringify({ title, form }).replace(/</g, '\\u003c');
  const thanks = form.thanks?.trim() || 'Thank you. Your answers were saved as a file: send it back to whoever sent you this form.';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:">
<title>${esc(title)}</title>
<style>
  :root { color-scheme: light dark; --ink: #1d1d1f; --muted: #6e6e73; --line: #d2d2d7; --paper: #fff; --page: #f5f5f7; --accent: #1d1d1f; --bad: #c4314b; }
  @media (prefers-color-scheme: dark) { :root { --ink: #f5f5f7; --muted: #a1a1a6; --line: #3a3a3c; --paper: #1c1c1e; --page: #000; --accent: #f5f5f7; --bad: #ff6b81; } }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--page); color: var(--ink); font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 640px; margin: 0 auto; padding: 48px 20px 80px; }
  h1 { font-size: 28px; line-height: 1.2; margin: 0 0 8px; letter-spacing: -0.01em; }
  .about { color: var(--muted); margin: 0 0 28px; white-space: pre-wrap; }
  .q { border: 1px solid var(--line); border-radius: 12px; background: var(--paper); padding: 18px 20px; margin: 0 0 14px; }
  .q-title { font-weight: 600; margin-bottom: 8px; }
  .help { color: var(--muted); font-size: 14px; margin: -4px 0 10px; white-space: pre-wrap; }
  .section { font-size: 20px; margin: 32px 0 6px; }
  input[type=text], input[type=number], input[type=date], textarea { width: 100%; font: inherit; color: inherit; background: transparent; border: 1px solid var(--line); border-radius: 8px; padding: 8px 10px; }
  .choices { display: grid; gap: 6px; }
  .choice { display: flex; gap: 10px; align-items: center; cursor: pointer; }
  .scale { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  .rank { margin: 0; padding-left: 1.4em; display: grid; gap: 6px; }
  .rank li { display: flex; align-items: center; gap: 6px; }
  .rank li span { flex: 1; }
  .rank button { width: 2em; }
  .times { display: grid; gap: 6px; }
  .time { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .time .when { min-width: 11em; font-weight: 600; }
  .step { display: grid; justify-items: center; gap: 2px; min-width: 36px; cursor: pointer; font-size: 14px; }
  .end { color: var(--muted); font-size: 14px; }
  input[type=radio], input[type=checkbox] { accent-color: var(--accent); width: 18px; height: 18px; }
  .problem { color: var(--bad); font-size: 14px; margin: 6px 0 0; }
  .problem:empty { display: none; }
  button { font: inherit; font-weight: 600; color: var(--paper); background: var(--accent); border: 0; border-radius: 8px; padding: 10px 22px; cursor: pointer; }
  .note { color: var(--muted); font-size: 13px; margin-top: 12px; }
</style>
</head>
<body>
<main>
<h1>${esc(title)}</h1>
${form.description ? `<p class="about">${esc(form.description)}</p>` : ''}
<div id="form">
<div id="questions"></div>
<button type="button" id="send">Send</button>
<p class="note">Send saves your answers as a small file. Send that file back to whoever gave you this form. Nothing is sent over the internet.</p>
</div>
<div id="done" hidden><p>${esc(thanks)}</p></div>
</main>
<script type="application/json" id="form-data">${json}</script>
<script>${SCRIPT}</script>
</body>
</html>
`;
}

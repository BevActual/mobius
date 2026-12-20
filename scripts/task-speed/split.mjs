// Where a turn's time went, from its turn-timings.jsonl rows (written by the host: bridge.rs note_timing):
//   model  the model rounds (each row's ms: start-up, thinking, writing);
//   own    Mobius running tools (from each tool call to its result), less the waiting inside them;
//   wait   waiting inside tools: a computer step waiting for the window to change and hold still (wait_ms), and
//          a question to the person, from when it was asked to the answer (the suite answers at once);
//   other  the rest: getting the message to the core, between rounds, and the window seeing the end.
// `steps` lists each model round and tool in order, so a slow one stands out.

/** The total length of time intervals, overlaps counted once (tools run side by side). */
export function covered(spans) {
  const sorted = spans.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  let total = 0;
  let end = -Infinity;
  for (const [a, b] of sorted) {
    if (b <= end) continue;
    total += b - Math.max(a, end);
    end = b;
  }
  return total;
}

/**
 * `rows`: the turn's rows; `sentAt`/`doneAt`: when the message went and when the turn was seen over (ms since 1970);
 * `asks`: the questions the suite answered, each `{ tool, at }` (when it answered).
 */
export function splitTurn(rows, sentAt, doneAt, asks = []) {
  const sent = rows.find((r) => r.step === 'sent');
  const start = sent?.at ?? sentAt;
  // The end the core reported, when it is there: closer than when the suite next looked.
  const doneRow = rows.findLast((r) => r.step === 'event' && (r.kind === 'done' || r.kind === 'failed' || r.kind === 'cancelled'));
  const end = doneRow?.at ?? doneAt;
  const ms = Math.max(0, end - start);
  const models = rows.filter((r) => r.step === 'model');
  const model_ms = models.reduce((a, r) => a + (r.ms ?? 0), 0);
  const first = models[0];
  const first_word_ms = first && first.first_text_ms != null && first.ms != null ? Math.max(0, first.at - first.ms + first.first_text_ms - start) : null;

  // Each tool call to its result, matched by name in order.
  const open = new Map();
  const spans = [];
  const steps = [];
  for (const r of rows) {
    if (r.step === 'model') steps.push({ step: 'model', at: r.at - start, ms: r.ms ?? 0, in: r.input ?? 0, cached: r.cached ?? 0, out: r.output ?? 0, tools_offered: r.tools_offered ?? 0, calls: r.tool_calls ?? 0 });
    if (r.step !== 'event') continue;
    if (r.kind === 'tool_call') {
      const list = open.get(r.name) ?? [];
      list.push(r.at);
      open.set(r.name, list);
    } else if (r.kind === 'tool_result') {
      const began = open.get(r.name)?.shift();
      if (began != null) spans.push([began, r.at, r.name]);
    }
  }
  const hostRows = rows.filter((r) => r.step === 'tool');
  const reflexes = rows.filter((r) => r.step === 'reflex');
  // Tools the window saw no events for (none when the core reports them all): their own times.
  const toolSpan = spans.length ? covered(spans) : hostRows.reduce((a, r) => a + (r.ms ?? 0), 0);
  for (const [a, b, name] of spans) {
    const host = hostRows.find((h) => h.name === name && h.at >= a - 5 && h.at <= b + 5);
    steps.push({ step: 'tool', name, at: a - start, ms: b - a, ...(host?.wait_ms != null ? { read_ms: host.read_ms, act_ms: host.act_ms, wait_ms: host.wait_ms } : {}) });
  }
  if (!spans.length) for (const h of hostRows) steps.push({ step: 'tool', name: h.name, at: h.at - (h.ms ?? 0) - start, ms: h.ms ?? 0, ...(h.wait_ms != null ? { wait_ms: h.wait_ms } : {}) });
  for (const r of reflexes) steps.push({ step: 'reflex', at: r.at - (r.ms ?? 0) - start, ms: r.ms ?? 0 });
  steps.sort((x, y) => x.at - y.at);

  const settle_ms = hostRows.reduce((a, r) => a + (r.wait_ms ?? 0), 0);
  // A question waits from when the core asked to when the suite answered.
  const asked = rows.filter((r) => r.step === 'event' && (r.kind === 'needs_approval' || r.kind === 'question')).map((r) => r.at);
  let ask_ms = 0;
  for (const a of asks) {
    const at = asked.filter((t) => t <= a.at).at(-1);
    if (at != null) ask_ms += a.at - at;
  }
  const wait_ms = settle_ms + ask_ms;
  const reflex_ms = reflexes.reduce((a, r) => a + (r.ms ?? 0), 0);
  const own_ms = Math.max(0, toolSpan - wait_ms) + reflex_ms;
  const sum = (k) => models.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  return {
    ms,
    first_word_ms,
    model_ms,
    model_rounds: models.length,
    tokens_in: sum('input'),
    tokens_cached: sum('cached'),
    tokens_out: sum('output'),
    tools_offered: Math.max(0, ...models.map((r) => r.tools_offered ?? 0)),
    tool_calls: spans.length || hostRows.length,
    own_ms,
    wait_ms,
    settle_ms,
    ask_ms,
    other_ms: Math.max(0, ms - model_ms - own_ms - wait_ms),
    steps,
  };
}

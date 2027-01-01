import type { RepeatPlan, RepeatTried } from '@mobius/shared';

/** What a folder others can repeat holds, and what came of trying it, in words (DocRepeat.tsx). */
const some = (n: number, one: string, many = `${one}s`) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
/** One or two by name, more by how many. */
const named = (all: readonly string[], many: string) => (all.length > 2 ? `${all.length} ${many}` : all.join(' and '));

export function needsSay(needs: RepeatPlan['needs']): string {
  const n = needs.packages?.length ?? 0, python = needs.python ? `Python ${needs.python.split('.').slice(0, 2).join('.')}${n ? ` and ${some(n, 'package')}, with versions` : ', and nothing else'}` : '';
  return [python, needs.node ? 'Node.js' : ''].filter(Boolean).join(', ') || 'Python';
}

export function rowsOf(p: RepeatPlan): { name: string; says: string }[] {
  return [
    { name: 'The paper', says: p.pdf ? 'Word and PDF' : 'Word' },
    ...(p.sheets.length ? [{ name: 'The data', says: `${named(p.sheets, 'workbooks')}, as CSV` }] : []),
    ...(p.notebooks.length ? [
      { name: p.notebooks.length === 1 ? 'The notebook' : 'The notebooks', says: `${named(p.notebooks, 'notebooks')}, ${p.notebooks.length === 1 ? 'opens' : 'open'} in Jupyter` },
      ...(p.files.length ? [{ name: p.notebooks.length === 1 ? 'What it reads' : 'What they read', says: named(p.files, 'files') }] : []),
      { name: p.notebooks.length === 1 ? 'What it needs' : 'What they need', says: needsSay(p.needs) },
    ] : []),
    ...(p.papers ? [{ name: 'References', says: `${some(p.papers, 'paper')}, as BibTeX` }] : []),
  ];
}

/** What came of trying it. `good`: everything the paper says came out the same. */
export function triedSay(t: RepeatTried): { good: boolean; says: string; more: string[] } {
  if (t.missing) return { good: false, says: `${t.missing === 'node' ? 'Node.js' : 'Python'} isn’t on this computer, so it couldn’t be tried.`, more: [] };
  if (t.stopped) return { good: false, says: 'Stopped before the end.', more: [] };
  if (t.error) return { good: false, says: `${t.error.notebook} stopped at code cell ${t.error.cell}.`, more: [`${t.error.name}: ${t.error.says}`] };
  if (t.numbers === undefined) return { good: false, says: t.message ? `It couldn’t be tried: ${t.message.replace(/\.$/, '')}.` : 'It couldn’t be tried.', more: [] };
  const differ = t.differ ?? [], redrawn = t.redrawn ?? 0, figures = t.figures ?? 0;
  if (!differ.length && !redrawn) {
    const what = [t.numbers ? `same ${t.numbers === 1 ? 'number' : `${t.numbers} numbers`}` : '', figures ? `same ${figures === 1 ? 'figure' : `${figures} figures`}` : ''].filter(Boolean).join(', ');
    return { good: true, says: `Run from the start in an empty folder${what ? `: ${what}` : ', to the end'}`, more: [] };
  }
  const off = [differ.length ? some(differ.length, 'number') : '', redrawn ? some(redrawn, 'figure') : ''].filter(Boolean).join(' and ');
  return {
    good: false,
    says: `Run from the start, ${off} came out otherwise.`,
    more: [...differ.map((d) => (d.now === null ? `${d.was} wasn’t there any more` : `${d.was} came out as ${d.now}`)), ...(redrawn ? [redrawn === 1 ? 'A figure was drawn otherwise' : `${redrawn} figures were drawn otherwise`] : []), 'If the notebook uses chance, give it a fixed seed'],
  };
}

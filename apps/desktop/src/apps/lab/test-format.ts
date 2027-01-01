/**
 * A page of Lab's Test (docs/agent/lab.md): models on this computer, one of Mobius's own jobs, and what each made of it. The
 * result of a model is put in the page by the program itself as it comes, so it is there whether or not the page was open.
 */
export interface TestResult {
  id: string; /** In bytes. */ size: number;
  /** Why it has no result. */ message?: string;
  right: number; asksRight: number; aMinute: number; memory: number;
  /** For each mail, the group it gave: '' where its answer could not be used. */
  said: string[];
}
export interface TestPage { models: string[]; results: TestResult[]; /** What else the file holds, kept as it is. */ rest: Record<string, unknown> }

const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
const words = (v: unknown): string[] => (Array.isArray(v) ? v.map((w) => (typeof w === 'string' ? w : '')) : []);

/** The page in a file's text; null when it is not one of Test's. */
export function parseTest(text: string): TestPage | null {
  let v: unknown;
  try { v = JSON.parse(text); } catch { return null; }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const { models, results, ...rest } = v as Record<string, unknown>;
  if (rest['kind'] !== 'test') return null;
  return {
    models: words(models).filter(Boolean), rest,
    results: (Array.isArray(results) ? results : []).flatMap((r: unknown): TestResult[] => {
      const o = (r ?? {}) as Record<string, unknown>;
      if (typeof o['id'] !== 'string') return [];
      return [{ id: o['id'], size: count(o['size']), right: count(o['right']), asksRight: count(o['asksRight']), aMinute: count(o['aMinute']), memory: count(o['memory']), said: words(o['said']), ...(typeof o['message'] === 'string' ? { message: o['message'] } : {}) }];
    }),
  };
}
const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)])) : v);
/** Its keys in the order of the alphabet, as the program writes them when it adds a result: a line that only moved would be taken for a change of the person's that got lost. */
export const writeTest = (p: TestPage): string => `${JSON.stringify(sorted({ version: 1, job: 'mail', ...p.rest, kind: 'test', models: p.models, results: p.results }), null, 2)}\n`;
export const NEW_TEST = writeTest({ models: [], results: [], rest: {} });

const QUANT = /[-_.](?:UD[-_])?((?:IQ|Q|TQ)(\d+)(?:_[A-Z0-9]+)*|(?:BF|FP?)(16|32))$/i;
/** A model's file as it is called here: the model, and how many bits its copy keeps of each number. */
export function modelName(id: string): { name: string; copy: string } {
  const file = (id.split(/[\\/]/).pop() ?? id).replace(/\.gguf$/i, '').replace(/-\d{5}-of-\d{5}$/, ''), found = QUANT.exec(file);
  const name = (found ? file.slice(0, found.index) : file).replace(/[-_]+/g, ' ').trim(), bits = found?.[2] ?? found?.[3];
  return { name: name || file, copy: bits ? `${bits}-bit copy` : '' };
}
/** What tells one copy from another where two keep as many bits: the letters after the number. */
export function copyNames(ids: readonly string[]): Map<string, { name: string; copy: string; whole: string }> {
  const named = ids.map((id) => ({ id, ...modelName(id) }));
  return new Map(named.map(({ id, name, copy }) => {
    const twin = named.some((n) => n.id !== id && n.name === name && n.copy === copy);
    const letters = twin ? QUANT.exec((id.split(/[\\/]/).pop() ?? id).replace(/\.gguf$/i, '').replace(/-\d{5}-of-\d{5}$/, ''))?.[0].slice(1) : undefined;
    const full = letters ? `${copy} (${letters})` : copy;
    return [id, { name, copy: full, whole: full ? `${name}, ${full.replace(' copy', '')}` : name }];
  }));
}
export const gb = (bytes: number): string => `${(bytes / 1e9).toFixed(1)} GB`;
export const GROUP_NAMES: Record<string, string> = { reply: 'Reply', later: 'Later', archive: 'Archive', '': 'No answer' };

/** As they stand in the list: copies of a model together, the largest first. */
export function inOrder<T extends { id: string; size: number }>(models: readonly T[]): T[] {
  const biggest = new Map<string, number>();
  for (const m of models) { const n = modelName(m.id).name; biggest.set(n, Math.max(biggest.get(n) ?? 0, m.size)); }
  return [...models].sort((a, b) => { const x = modelName(a.id).name, y = modelName(b.id).name; return x === y ? b.size - a.size : (biggest.get(y)! - biggest.get(x)!) || x.localeCompare(y); });
}

/** Who got the most right, in a sentence. */
export function headline(results: readonly TestResult[], called: (id: string) => string): string {
  const done = results.filter((r) => !r.message), most = Math.max(...done.map((r) => r.right)), best = done.filter((r) => r.right === most);
  if (!best.length) return 'No model could do the test';
  if (done.length === 1) return `${called(best[0]!.id)} got ${most} of ${best[0]!.said.length} right`;
  if (best.length === done.length) return `${done.length === 2 ? 'Both' : `All ${done.length}`} got ${most} right`;
  if (best.length === 1) return `${called(best[0]!.id)} got the most right`;
  return best.length === 2 ? `${called(best[0]!.id)} and ${called(best[1]!.id)} got the most right` : `${best.length} models got the most right`;
}

/** Fewer mails apart than this, and another try could turn it round. */
export const CLOSE = 4;
/** Said of a model that gave every mail one answer: what it has right is then only how many mails that answer happens to fit. */
export function oneAnswer(one: TestResult): string {
  const said = new Set(one.said), only = one.said[0] ?? '';
  if (one.message || one.said.length < 10 || said.size !== 1) return '';
  return only ? `It put every mail in ${GROUP_NAMES[only] ?? only}, so it isn’t telling them apart.` : 'None of its answers could be used.';
}
/** What to make of a model beside the best, in a sentence or two; nothing where the numbers say it. */
export function besideBest(one: TestResult, results: readonly TestResult[], called: (id: string) => string): string {
  const done = results.filter((r) => !r.message && r.said.length), best = [...done].sort((a, b) => b.right - a.right || a.memory - b.memory)[0];
  if (!best || done.length < 2 || one.message) return '';
  const less = (best.memory - one.memory) / 1e9, behind = best.right - one.right;
  if (best.id === one.id) {
    const near = done.find((r) => r.id !== one.id && one.right - r.right < CLOSE && one.memory - r.memory >= 5e8);
    return near ? `${called(near.id)} came so close that it could be chance, and takes ${((one.memory - near.memory) / 1e9).toFixed(1)} GB less memory.` : '';
  }
  if (behind < CLOSE) return `So close to ${called(best.id)} that it could be chance${less >= 0.5 ? `, with ${less.toFixed(1)} GB less memory` : ''}.`;
  return `${behind} fewer right than ${called(best.id)}.`;
}

/** The mails that models gave different groups, by their place in the test; with one model, the ones it got wrong. */
export function apart(results: readonly TestResult[], mails: readonly { group: string }[]): number[] {
  const done = results.filter((r) => !r.message);
  if (!done.length) return [];
  return mails.flatMap((m, k) => ((done.length === 1 ? done[0]!.said[k] !== m.group : done.some((r) => r.said[k] !== done[0]!.said[k])) ? [k] : []));
}

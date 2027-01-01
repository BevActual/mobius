import type { CiteRun, Paper, ShownCites } from '@mobius/shared';

/** The preview's papers, with enough of APA to look at (the real styles are the Rust core's, papers.rs). */
const PAPERS: Paper[] = [
  { id: 'whittingham2004', type: 'article-journal', title: 'Lithium batteries and cathode materials', author: [{ family: 'Whittingham', given: 'M. Stanley' }], issued: { 'date-parts': [[2004]] }, 'container-title': 'Chemical Reviews', volume: '104', issue: '10', page: '4271–4302', DOI: '10.1021/cr020731c' },
  { id: 'goodenough2013', type: 'article-journal', title: 'The Li-ion rechargeable battery: A perspective', author: [{ family: 'Goodenough', given: 'John B.' }, { family: 'Park', given: 'Kyu-Sung' }], issued: { 'date-parts': [[2013]] }, 'container-title': 'Journal of the American Chemical Society', volume: '135', issue: '4', page: '1167–1176', DOI: '10.1021/ja3091438' },
  { id: 'armand2008', type: 'article-journal', title: 'Building better batteries', author: [{ family: 'Armand', given: 'Michel' }, { family: 'Tarascon', given: 'Jean-Marie' }], issued: { 'date-parts': [[2008]] }, 'container-title': 'Nature', volume: '451', issue: '7179', page: '652–657', DOI: '10.1038/451652a' },
];
const ELSEWHERE: Paper = { type: 'article-journal', title: 'Challenges for rechargeable Li batteries', author: [{ family: 'Goodenough', given: 'John B.' }, { family: 'Kim', given: 'Youngsik' }], issued: { 'date-parts': [[2010]] }, 'container-title': 'Chemistry of Materials', volume: '22', issue: '3', page: '587–603', DOI: '10.1021/cm901452z' };
const fail = (message: string) => ({ ok: false as const, message });
const year = (p: Paper) => p.issued?.['date-parts']?.[0]?.[0] ?? 'n.d.';
const initials = (given = '') => given.split(/[\s]+/).filter(Boolean).map((w) => (w.includes('-') ? w.split('-').map((x) => `${x[0]}.`).join('-') : `${w[0]}.`)).join(' ');

function entry(p: Paper): CiteRun[] {
  const people = (p.author ?? []).map((a) => a.literal ?? `${a.family}, ${initials(a.given)}`);
  const who = people.length > 1 ? `${people.slice(0, -1).join(', ')}, & ${people.at(-1)}` : people[0] ?? '';
  return [
    { text: `${who} (${year(p)}). ${p.title}. ` }, { text: p['container-title'] ?? '', italic: true }, { text: ', ' }, { text: p.volume ?? '', italic: true },
    { text: `${p.issue ? `(${p.issue})` : ''}, ${p.page ?? ''}. ` }, ...(p.DOI ? [{ text: `https://doi.org/${p.DOI}`, link: `https://doi.org/${p.DOI}` }] : []),
  ];
}

function show(cites: string[], style: string): ShownCites {
  const numbers = ['ieee', 'vancouver', 'nature', 'ama', 'acs'].includes(style);
  const used: Paper[] = [];
  const shown = cites.map((source) => {
    const missing: string[] = [];
    const words = source.split(';').flatMap((piece) => {
      const m = /(-?)@([\w-]+)(?:,\s*(.*))?/.exec(piece);
      const p = PAPERS.find((x) => x.id === m?.[2]);
      if (!p) { if (m) missing.push(m[2]!); return []; }
      if (!used.includes(p)) used.push(p);
      const names = (p.author ?? []).map((a) => a.family ?? a.literal);
      const who = names.length > 2 ? `${names[0]} et al.` : names.join(' & ');
      return [numbers ? String(used.indexOf(p) + 1) : [...(m![1] ? [] : [who]), year(p), ...(m![3] ? [m![3]] : [])].join(', ')];
    });
    return { runs: words.length ? [{ text: numbers ? `[${words.join(', ')}]` : `(${words.join('; ')})` }] : [], missing };
  });
  const list = numbers ? used : [...used].sort((a, b) => entry(a)[0]!.text.localeCompare(entry(b)[0]!.text));
  return { cites: shown, list: list.map((p, i) => ({ id: p.id!, runs: [...(numbers ? [{ text: `[${i + 1}] ` }] : []), ...entry(p)] })), hanging: !numbers };
}

export const PREVIEW_PAPERS: Record<string, (...args: never[]) => unknown> = {
  'papers.list': () => [...PAPERS],
  'papers.styles': () => [['apa', 'APA'], ['mla', 'MLA'], ['chicago', 'Chicago (author, date)'], ['harvard', 'Harvard'], ['ieee', 'IEEE'], ['vancouver', 'Vancouver'], ['nature', 'Nature'], ['ama', 'AMA'], ['acs', 'ACS']].map(([id, name]) => ({ id, name })),
  'papers.show': ((cites: string[], style: string) => show(cites, style)) as never,
  'papers.add': ((paper: Paper) => {
    const had = PAPERS.find((p) => (paper.DOI ? p.DOI === paper.DOI : p.title === paper.title));
    if (had) return had;
    const base = `${(paper.author?.[0]?.family ?? paper.author?.[0]?.literal ?? 'paper').toLowerCase().replace(/\W/g, '')}${paper.issued ? year(paper) : ''}`;
    let id = base;
    for (let n = 0; PAPERS.some((p) => p.id === id); n += 1) id = `${base}${String.fromCharCode(97 + n)}`;
    PAPERS.unshift({ ...paper, id });
    return PAPERS[0];
  }) as never,
  'papers.edit': ((id: string, paper: Paper) => { const at = PAPERS.findIndex((p) => p.id === id); if (at < 0) return fail('that paper is not there'); PAPERS[at] = { ...paper, id }; return PAPERS[at]; }) as never,
  'papers.remove': ((id: string) => { const at = PAPERS.findIndex((p) => p.id === id); if (at >= 0) PAPERS.splice(at, 1); return { ok: true }; }) as never,
  'papers.import': (() => fail('papers from a file need the Mobius app')) as never,
  'papers.near': ((words: string) => {
    const has = (s: string) => words.toLowerCase().split(/\s+/).every((w) => s.toLowerCase().includes(w));
    return { pages: has('Challenges for rechargeable Li batteries pubs.acs.org') ? [{ id: 't', title: 'Challenges for rechargeable Li batteries', url: 'https://pubs.acs.org/doi/10.1021/cm901452z' }] : [], pdfs: ['pdf/Papers/Cell aging test.pdf'].filter(has) };
  }) as never,
  'papers.check': ((ids: string[]) => ({ papers: PAPERS.filter((p) => ids.includes(p.id!)).map((p) => ({ id: p.id, title: p.title, state: 'right' })) })) as never,
  'papers.leave': () => ({ ok: true }),
  'papers.lookUp': (() => ({ choices: [ELSEWHERE] })) as never,
  'papers.fromTab': (() => ({ paper: ELSEWHERE })) as never,
  'papers.fromPdf': (() => fail('no paper was found for that PDF')) as never,
};

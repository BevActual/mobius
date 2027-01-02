// Who made what is in the engine: every crate it is built from, with its licence's words, as one text that goes along
// with it in Mobius's installer and in every game shared as a page. `make.mjs` writes it; scripts/check-licences.mjs is
// what sees to it that each may be used.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const TARGET = 'wasm32-unknown-unknown';
/** A crate may be used under any of its licences: the shortest to give, and the one that names who wrote it. */
const FIRST = [/mit/i, /zlib/i, /bsd/i, /isc/i, /unicode/i, /apache/i];

export function credits(root) {
  const cargo = (args) => execFileSync('cargo', ['+1.97.1', ...args], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  const inside = new Set(cargo(['tree', '--locked', '--target', TARGET, '-e', 'normal', '--prefix', 'none', '-f', '{p}']).split('\n').map((l) => /^(\S+) v(\S+)/.exec(l)).filter(Boolean).map((m) => `${m[1]} ${m[2]}`));
  const all = JSON.parse(cargo(['metadata', '--locked', '--format-version', '1', '--filter-platform', TARGET])).packages;
  const crates = all.filter((p) => p.source && inside.has(`${p.name} ${p.version}`)).sort((a, b) => a.name.localeCompare(b.name, 'en') || a.version.localeCompare(b.version, 'en'));
  /** The same words for several crates are given once, under all their names. */
  const words = new Map(), without = [];
  for (const p of crates) {
    const at = path.dirname(p.manifest_path), named = `${p.name} ${p.version}`;
    const files = fs.readdirSync(at).filter((f) => /^(licen[cs]e|copying|notice|unlicense)/i.test(f) && fs.statSync(path.join(at, f)).isFile());
    const own = files.filter((f) => !/^notice/i.test(f)), one = FIRST.map((kind) => own.find((f) => kind.test(f))).find(Boolean) ?? own[0];
    if (!one) { without.push(`${named} (${p.license}), ${p.authors.map((a) => a.replace(/ *<.*>/, '')).join(', ') || 'its authors'}, ${p.repository ?? `https://crates.io/crates/${p.name}`}`); continue; }
    for (const f of [one, ...files.filter((f) => /^notice/i.test(f))]) {
      const text = fs.readFileSync(path.join(at, f), 'utf8').replaceAll('\r\n', '\n').trim();
      words.set(text, [...(words.get(text) ?? []), named]);
    }
  }
  const font = fs.readFileSync(path.join(root, 'assets', fs.readdirSync(path.join(root, 'assets')).find((f) => /^(ofl|licen[cs]e)/i.test(f))), 'utf8').trim();
  const line = '-'.repeat(80);
  return [
    `Play's engine is made with Bevy (https://bevy.org) and ${crates.length} other open source packages. Thank you to everybody who wrote them.`,
    crates.map((p) => `${p.name} ${p.version}: ${p.license}`).join('\n'),
    ...(without.length ? [`These carry no licence text of their own; each is offered under the licence named:\n${without.join('\n')}`] : []),
    ...[...words].map(([text, names]) => `${names.join(', ')}\n\n${text}`),
    // Its licence asks that it is named, in every game it is used in too.
    'How people walk and run comes from the 100STYLE dataset by Ian Mason (https://www.ianxmason.com/100style/), cut into pieces and laid on other bones, under Creative Commons Attribution 4.0 International (https://creativecommons.org/licenses/by/4.0/).',
    `The letters are Inter\n\n${font}`,
  ].join(`\n\n${line}\n\n`) + '\n';
}

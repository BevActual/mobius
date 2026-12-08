/**
 * Insert › Symbol (Word's and Google Docs' special characters): the ones people reach for, in groups, each with the
 * words it is found by. The last few chosen come first, kept on this device.
 */
export interface DocSymbol { char: string; name: string }
export interface SymbolGroup { id: string; label: string; symbols: readonly DocSymbol[] }

const s = (char: string, name: string): DocSymbol => ({ char, name });

export const SYMBOL_GROUPS: readonly SymbolGroup[] = [
  { id: 'punctuation', label: 'Punctuation', symbols: [
    s('—', 'em dash'), s('–', 'en dash'), s('…', 'ellipsis'), s('“', 'left double quote'), s('”', 'right double quote'), s('‘', 'left single quote'),
    s('’', 'right single quote apostrophe'), s('«', 'left guillemet'), s('»', 'right guillemet'), s('•', 'bullet'), s('·', 'middle dot'), s('§', 'section'),
    s('¶', 'pilcrow paragraph'), s('†', 'dagger'), s('‡', 'double dagger'), s('©', 'copyright'), s('®', 'registered'), s('™', 'trade mark trademark'),
    s('°', 'degree'), s('′', 'prime feet minutes'), s('″', 'double prime inches seconds'), s('¿', 'inverted question'), s('¡', 'inverted exclamation'), s('№', 'numero number'),
  ] },
  { id: 'arrows', label: 'Arrows', symbols: [
    s('→', 'right arrow'), s('←', 'left arrow'), s('↑', 'up arrow'), s('↓', 'down arrow'), s('↔', 'left right arrow'), s('↕', 'up down arrow'),
    s('⇒', 'double right arrow implies'), s('⇐', 'double left arrow'), s('⇔', 'double left right arrow iff'), s('↗', 'north east arrow'), s('↘', 'south east arrow'), s('↩', 'return arrow'),
  ] },
  { id: 'maths', label: 'Maths', symbols: [
    s('±', 'plus minus'), s('×', 'times multiply'), s('÷', 'divide'), s('≈', 'approximately'), s('≠', 'not equal'), s('≤', 'less or equal'),
    s('≥', 'greater or equal'), s('∞', 'infinity'), s('√', 'square root'), s('∑', 'sum sigma'), s('∏', 'product'), s('∫', 'integral'),
    s('∂', 'partial'), s('∆', 'delta increment'), s('∈', 'element of in'), s('∉', 'not element of'), s('∩', 'intersection'), s('∪', 'union'),
    s('⊂', 'subset'), s('∀', 'for all'), s('∃', 'exists'), s('¬', 'not'), s('∧', 'and'), s('∨', 'or'),
    s('½', 'half'), s('⅓', 'third'), s('¼', 'quarter'), s('¾', 'three quarters'), s('‰', 'per mille'), s('µ', 'micro'),
  ] },
  { id: 'greek', label: 'Greek', symbols: [
    s('α', 'alpha'), s('β', 'beta'), s('γ', 'gamma'), s('δ', 'delta'), s('ε', 'epsilon'), s('θ', 'theta'), s('λ', 'lambda'), s('μ', 'mu'),
    s('π', 'pi'), s('ρ', 'rho'), s('σ', 'sigma'), s('τ', 'tau'), s('φ', 'phi'), s('χ', 'chi'), s('ψ', 'psi'), s('ω', 'omega'),
    s('Γ', 'capital gamma'), s('Δ', 'capital delta'), s('Θ', 'capital theta'), s('Λ', 'capital lambda'), s('Π', 'capital pi'), s('Σ', 'capital sigma'), s('Φ', 'capital phi'), s('Ω', 'capital omega ohm'),
  ] },
  { id: 'money', label: 'Money', symbols: [
    s('€', 'euro'), s('£', 'pound sterling'), s('¥', 'yen yuan'), s('¢', 'cent'), s('₹', 'rupee'), s('₩', 'won'), s('₽', 'rouble'), s('₿', 'bitcoin'),
    s('₺', 'lira'), s('₫', 'dong'), s('₴', 'hryvnia'), s('¤', 'currency'),
  ] },
  { id: 'marks', label: 'Marks', symbols: [
    s('✓', 'check tick'), s('✗', 'cross'), s('★', 'star'), s('☆', 'empty star'), s('♥', 'heart'), s('☐', 'box'), s('☑', 'checked box'), s('☒', 'crossed box'),
    s('⚠', 'warning'), s('ℹ', 'information'), s('☎', 'telephone'), s('✉', 'envelope mail'), s('⌘', 'command key'), s('⌥', 'option key'), s('⇧', 'shift key'), s('⏎', 'return key'),
  ] },
];

const ALL = SYMBOL_GROUPS.flatMap((g) => g.symbols);

/** The symbols whose name (or the character itself) has every word typed. */
export function findSymbols(query: string): DocSymbol[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return ALL.filter((sym) => words.every((w) => sym.char === w || sym.name.split(' ').some((n) => n.startsWith(w))));
}

export const RECENT_KEY = 'mobius.docs.symbols';
const MAX_RECENT = 12;

/** The recently chosen, newest first; anything that is not one of ours is dropped. */
export function readRecent(raw: string | null): DocSymbol[] {
  try {
    const list = JSON.parse(raw ?? '[]') as unknown;
    if (!Array.isArray(list)) return [];
    return list.flatMap((c) => ALL.filter((sym) => sym.char === c)).slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

/** The list with this one first. */
export function withRecent(recent: readonly DocSymbol[], chosen: DocSymbol): string[] {
  return [chosen.char, ...recent.map((r) => r.char).filter((c) => c !== chosen.char)].slice(0, MAX_RECENT);
}

/** Today as Word's Insert › Date writes it in the reader's own way: "8 December 2026", "December 8, 2026". */
export function dateText(when: Date, locale?: string): string {
  return when.toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });
}

/** Equations as Docs and notebooks keep them (`$…$` in a line, `$$ … $$` on lines of their own), drawn as MathML by Temml. */

/** `$x^2$` in a line: no space just inside either `$`, and no digit straight after the closing one ("$5 and $6" is money). */
export const INLINE_MATH = /^\$(?!\$)(?!\s)((?:\\.|[^$\\\n])+?)(?<!\s)\$(?!\d)/;
/** `$$ … $$` on lines of its own. */
export const BLOCK_MATH = /^\$\$[ \t]*\n?([\s\S]+?)\n?[ \t]*\$\$[ \t]*(?:\n|$)/;

type Temml = typeof import('temml');
let temml: Promise<Temml> | null = null;
/** Temml is read the first time an equation is shown, so documents without one never load it. */
const loadTemml = (): Promise<Temml> => (temml ??= import('temml').then((m) => ((m as unknown as { default?: Temml }).default ?? m)));

/** The equation as MathML (with a line saying what is wrong where the LaTeX cannot be read). */
export async function mathMarkup(tex: string, display: boolean): Promise<string> {
  const t = await loadTemml();
  return t.renderToString(tex, { displayMode: display, throwOnError: false, annotate: true });
}

import { DocStylePanel } from './DocStylePanel';
import type { ReactNode } from 'react';
import { BAR_ICONS as I, OneBarTools, PanelTab, useInspector, useNoSide, type BarTool, type MenuEntry, type ToolList } from '../../ui';

/**
 * Docs' tools in the one-row bar (docs/design/guide.md, The top bar): Add, Style and Review, and nothing that comes and
 * goes. What is done to the whole document is under its name; the tools for chosen words, a picture or a table stand
 * beside them in the page (DocBeside.tsx).
 */
export interface DocsBarState {
  style: string; bold: boolean; italic: boolean; underline: boolean; strike: boolean; code: boolean; highlight: boolean; sup: boolean; sub: boolean; link: boolean;
  bullet: boolean; ordered: boolean; task: boolean; quote: boolean; suggestions: number;
  look: { color: string | null; font: string | null; size: number | null }; align: string | null | undefined;
}
export interface DocsBarDoes {
  bold: () => void; italic: () => void; underline: () => void; strike: () => void; code: () => void; highlight: () => void; sup: () => void; sub: () => void;
  bullet: () => void; ordered: () => void; task: () => void; quote: () => void; link: () => void;
  style: (id: string) => void; align: (id: string | null) => void; look: (change: { color?: string | undefined; font?: string | undefined; size?: number | undefined }) => void;
}

export function DocsBar({ state, does, insert, file, review, share, viewing, mod, aligns, page, app = 'docs', extra = [] }: {
  /** What is set for the whole page, at the foot of Style when it is kept open at the side. */
  page?: ReactNode;
  /** The app this bar is in: Knowledge's pages use it too, with tools of their own beside Style. */
  app?: string;
  extra?: readonly BarTool[];
  state: DocsBarState;
  does: DocsBarDoes;
  /** What can be put in the page; `add` marks those that stand in Add, the rest are found with Ctrl+K. */
  insert: readonly (MenuEntry & { add?: boolean })[];
  /** What the document's name offers. */
  file: readonly MenuEntry[];
  review: readonly MenuEntry[];
  /** What Share offers, for Ctrl+K: "word" finds the Word file. */
  share: readonly MenuEntry[];
  viewing: boolean;
  mod: string;
  aligns: readonly { id: string; label: string; icon: string }[];
}) {
  const s = state, side = useInspector(), noSide = useNoSide();
  const styleTool: BarTool = { label: 'Style', title: 'Style: headings, fonts and lists', icon: I.style, side: 'style', panel: (close) => <DocStylePanel state={s} does={does} mod={mod} aligns={aligns} onDone={close} /> };
  const reviewTool: BarTool = { label: 'Review', name: s.suggestions > 0 ? `Review, ${s.suggestions} suggested` : 'Review', title: 'Review: suggestions, comments and find', icon: I.review, menu: review, ...(s.suggestions > 0 ? { count: s.suggestions } : {}) };
  const row = (label: string, checked: boolean, run: () => void, keys?: string): MenuEntry => ({ label, checked, run, ...(keys ? { keys } : {}) });
  // Everything Style and the page's own small bars hold, by name for Ctrl+K.
  const words: ToolList[] = viewing ? [] : [
    { label: 'Style', entries: [
      ...DOC_STYLES.map(([id, label, key]) => row(label, s.style === id, () => does.style(id), `${mod}Alt+${key}`)),
      row('Bold', s.bold, does.bold, `${mod}B`), row('Italic', s.italic, does.italic, `${mod}I`), row('Underline', s.underline, does.underline, `${mod}U`),
      row('Strikethrough', s.strike, does.strike, `${mod}Shift+S`), row('Highlight', s.highlight, does.highlight, `${mod}Shift+H`), row('Code', s.code, does.code, `${mod}E`),
      row('Superscript', s.sup, does.sup, `${mod}.`), row('Subscript', s.sub, does.sub, `${mod},`),
      { label: s.link ? 'Remove the link' : 'Add a link…', run: does.link },
      row('Bulleted list', s.bullet, does.bullet, `${mod}Shift+8`), row('Numbered list', s.ordered, does.ordered, `${mod}Shift+7`), row('Checklist', s.task, does.task, `${mod}Shift+9`), row('Quote', s.quote, does.quote, `${mod}Shift+B`),
      ...aligns.map((a) => row(`Align ${a.label.toLowerCase().replace(/^align /, '')}`, (s.align ?? 'left') === a.id, () => does.align(a.id === 'left' ? null : a.id))),
    ] },
  ];
  const add = viewing ? [] : insert.filter((e) => e.add).map(({ add: _add, ...e }) => e);
  const rest = viewing ? [] : insert.filter((e) => !e.add);
  return (<>
    {!viewing && noSide && <PanelTab id="style" name="Style">{side.open && side.active === 'style' && <DocStylePanel state={s} does={does} mod={mod} aligns={aligns} onDone={() => undefined} kept={page ?? null} />}</PanelTab>}
    <OneBarTools app={app} add={add} fixed={viewing ? [reviewTool] : [styleTool, reviewTool]} groups={[extra]} name={file} tools={[...words, ...(rest.length ? [{ label: 'Add', entries: rest }] : []), { label: 'Review', entries: review }, { label: 'Share', entries: share }]} />
  </>);
}

export const DOC_STYLES = [['h1', 'Title', '1'], ['h2', 'Heading', '2'], ['h3', 'Subheading', '3'], ['p', 'Body', '0'], ['code', 'Code block', 'C']] as const;

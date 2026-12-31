/**
 * A document or a note slid back through time: the page itself, as it was at each moment it was kept, with what changed at that
 * moment marked in it, and a glass slider under it. Going back is saved like typing, so it can be undone.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Extension } from '@tiptap/core';
import { createPortal } from 'react-dom';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PmNode } from '@tiptap/pm/model';
import type { NoteVersion } from '@mobius/shared';
import { timeLabel } from '../time/dates';
import { dayOf } from './NoteHistory';
import { copyText } from './note-share';
import { changeWords, pageChange, type PageBlock, type PageChange } from './through-time';
import { Button } from '../../ui';
import './through-time.css';

const pastKey = new PluginKey<DecorationSet>('doc-past');
/** Drawn for the page being written, not for one that was: what Mobius just changed, comments, find, the placeholder. */
const NOW_ONLY = new Set(['docChanges', 'docMeta', 'docComments', 'mobiusFind', 'placeholder', 'docSuggesting', 'docToday', 'noteComments', 'noteMeta', 'noteCited', 'noteFold', 'sharedPresence']);

const blocksOf = (doc: PmNode) => {
  const out: (PageBlock & { pos: number })[] = [];
  // One character for each thing in a line that is not text, so a place in the words is a place in the page.
  doc.descendants((node, pos) => { if (!node.isTextblock) return true; out.push({ pos: pos + 1, text: node.textBetween(0, node.content.size, undefined, '\ufffc'), part: doc.resolve(pos).index(0), heading: node.type.name === 'heading' }); return false; });
  return out;
};

function marksOf(doc: PmNode, change: PageChange | null, when: string, meta: string): DecorationSet {
  const marks: Decoration[] = [];
  const blocks = blocksOf(doc);
  const struck = (text: string, tag: 'span' | 'p') => () => { const el = document.createElement(tag); el.className = 'past-gone'; el.textContent = text; return el; };
  if (when && doc.firstChild?.type.name === 'heading') {
    marks.push(Decoration.widget(doc.firstChild.nodeSize, () => { const p = document.createElement('p'); p.className = meta; p.textContent = when; return p; }, { side: -10, key: `when:${when}` }));
  }
  for (const c of change?.blocks ?? []) {
    const at = blocks[c.block];
    if (!at) continue;
    for (const r of c.added) if (r.to > r.from) marks.push(Decoration.inline(at.pos + r.from, at.pos + r.to, { class: 'past-new' }));
    for (const g of c.gone) marks.push(Decoration.widget(at.pos + g.at, struck(g.text, 'span'), { side: -1, key: `gone:${g.at}:${g.text}` }));
  }
  for (const g of change?.gone ?? []) {
    const at = blocks[g.before];
    // Beside the top-level block it stood before, so a list or a table is not broken open.
    const pos = at ? doc.resolve(at.pos).before(1) : doc.content.size;
    marks.push(Decoration.widget(pos, struck(g.text, 'p'), { side: -1, key: `gone:${g.before}:${g.text}` }));
  }
  return DecorationSet.create(doc, marks);
}

/** What the slider can stop at: each version kept, oldest first, then the page now. */
interface Stop { content: string; whenMs: number | null; /** Who made the change that led here. */ by: 'Mobius' | 'You' | null; name?: string }
function stopsOf(versions: readonly NoteVersion[], now: string): Stop[] {
  const old = [...versions].sort((a, b) => a.whenMs - b.whenMs);
  // A checkpoint is the page just before Mobius worked on it, so what came next was Mobius's.
  const by = (i: number) => (i === 0 ? null : old[i - 1]!.source === 'checkpoint' ? 'Mobius' : 'You');
  return [...old.map((v, i): Stop => ({ content: v.content, whenMs: v.whenMs, by: by(i), ...(v.name ? { name: v.name } : {}) })), { content: now, whenMs: null, by: by(old.length) }];
}

export function ThroughTime({ kind, path, text, editor, over, first = null, onRestore, onList, onClose, onNote }: {
  kind: 'docs' | 'notes';
  path: string; text: string;
  /** The page's own editor: the past is drawn by one like it, so it looks the same. */
  editor: Editor;
  /** What the slider lies over: the document's whole area, so it stays while the page scrolls. */
  over: HTMLElement | null;
  /** The version to begin at; the page as it is now when left out. */
  first?: number | null;
  onRestore: (content: string, whenMs: number) => void;
  /** The same versions as a list, compared line by line. */
  onList: () => void;
  onClose: () => void;
  onNote: (text: string) => void;
}) {
  const [versions, setVersions] = useState<NoteVersion[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const [change, setChange] = useState<PageChange | null>(null);
  const [did, setDid] = useState('');
  const range = useRef<HTMLInputElement>(null);
  const look = useRef<{ change: PageChange | null; when: string }>({ change: null, when: '' });
  const page = useEditor({
    injectCSS: false,
    editable: false,
    extensions: [
      ...(editor.options.extensions ?? []).filter((e) => !NOW_ONLY.has(e.name)),
      Extension.create({
        name: 'docPast',
        addProseMirrorPlugins() {
          return [new Plugin<DecorationSet>({
            key: pastKey,
            state: { init: () => DecorationSet.empty, apply: (tr, was) => (tr.getMeta(pastKey) ? marksOf(tr.doc, look.current.change, look.current.when, kind === 'docs' ? 'doc-meta' : 'note-meta') : was.map(tr.mapping, tr.doc)) },
            props: { decorations: (state) => pastKey.getState(state) },
          })];
        },
      }),
    ],
    content: '',
    editorProps: { attributes: { class: kind === 'docs' ? 'doc-page' : 'note-page', 'aria-label': kind === 'docs' ? 'The document as it was' : 'The note as it was', role: 'document' } },
  });

  useEffect(() => {
    let live = true;
    const read = window.mobius[kind]?.versions;
    void Promise.resolve(read ? read(path) : []).then((v) => {
      if (!live) return;
      if (!Array.isArray(v)) setProblem(v.message);
      setVersions(Array.isArray(v) ? v : []);
    }).catch(() => { if (live) { setVersions([]); setProblem('The earlier versions could not be read.'); } });
    return () => { live = false; };
  }, [path]);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); close.current(); } };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const stops = useMemo(() => stopsOf(versions ?? [], text), [versions, text]);
  const last = stops.length - 1;
  const begin = first === null || !versions?.length ? last : Math.max(0, stops.findLastIndex((s) => s.whenMs !== null && s.whenMs <= first));
  const index = Math.min(at ?? begin, last);
  const stop = stops[index]!;
  const now = Date.now();
  const when = stop.whenMs === null ? 'Now' : `${dayOf(stop.whenMs, now)}, ${timeLabel(stop.whenMs)}`;
  useEffect(() => { if (versions?.length) range.current?.focus({ preventScroll: true }); }, [versions]);

  // The page at this moment, and what changed since the moment before it.
  useEffect(() => {
    if (!page || page.isDestroyed || versions === null) return;
    const put = (content: string) => page.chain().setMeta('addToHistory', false).setContent(content, { contentType: 'markdown', emitUpdate: false }).run();
    let was: string[] | null = null;
    if (index > 0) { put(stops[index - 1]!.content); was = blocksOf(page.state.doc).map((b) => b.text); }
    put(stop.content);
    const blocks = blocksOf(page.state.doc);
    const found = was ? pageChange(was, blocks.map((b) => b.text)) : null;
    setDid(found ? changeWords(found, blocks) : '');
    look.current = { change: found, when: stop.whenMs === null ? 'As it is now' : `As it was ${/^(To|Yes)/.test(when) ? when[0]!.toLowerCase() + when.slice(1) : when}` };
    page.view.dispatch(page.state.tr.setMeta(pastKey, true));
    setChange(found);
    // What changed comes into view; a change already in view leaves the page where it is.
    const first = page.view.dom.querySelector('.past-new, .past-gone');
    const scroller = page.view.dom.closest('.doc-scroll, .note-scroll');
    if (first && scroller) {
      const r = first.getBoundingClientRect(), s = scroller.getBoundingClientRect();
      if (r.top < s.top + 60 || r.bottom > s.bottom - 160) scroller.scrollBy({ top: r.top - s.top - s.height / 3 });
    }
  }, [page, stops, index, versions]); // eslint-disable-line react-hooks/exhaustive-deps

  const copy = async () => {
    if (!page) return;
    const { from, to, empty } = page.state.selection;
    const blocks = blocksOf(page.state.doc);
    const words = !empty ? page.state.doc.textBetween(from, to, '\n\n')
      : change?.blocks.length ? change.blocks.map((c) => blocks[c.block]?.text ?? '').join('\n\n')
        : change?.gone.length ? change.gone.map((g) => g.text).join('\n\n') : page.state.doc.textBetween(0, page.state.doc.content.size, '\n\n');
    onNote((await copyText(words.replace(/\ufffc/g, ''))) ? 'Copied.' : 'It could not be copied.');
  };
  const story = stop.by ? `${stop.by === 'You' ? 'you' : 'Mobius'} ${did}` : index === 0 && last > 0 ? 'the first one kept' : '';
  const none = versions !== null && last === 0;

  return (
    <>
      <EditorContent editor={page} className={`${kind === 'docs' ? 'doc-paper' : 'note-paper'} past-page`} data-past={stop.whenMs !== null || undefined} />
      {over && createPortal(<div className="past-bar" role="group" aria-label="Back through time">
        <div className="past-head">
          <p role="status"><b>{none ? 'No earlier versions yet' : when}</b>{!none && story && <span>{stop.name ? `${stop.name}, ` : ''}{story}</span>}{none && <span>{problem ?? 'One is kept every few minutes as you write, and before Mobius changes the page.'}</span>}</p>
          {!none && <><Button kind="quiet" title="Every version in a list, compared line by line" onClick={onList}>List</Button><Button title="Copies the words you selected, or what changed here" onClick={() => void copy()}>Copy this part</Button></>}
          {stop.whenMs !== null ? <Button kind="primary" onClick={() => onRestore(stop.content, stop.whenMs!)}>Go back to here</Button> : <Button kind="primary" onClick={onClose}>Done</Button>}
          {stop.whenMs !== null && <button type="button" className="past-close" aria-label="Back to the page" title="Back to the page as it is now (Esc)" onClick={onClose}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg></button>}
        </div>
        {!none && versions && (
          <div className="past-slide" style={{ ['--at' as string]: last ? index / last : 1 } as CSSProperties}>
            <span>{dayOf(stops[0]!.whenMs!, now)}</span>
            <div className="past-track">
              {stops.map((s, i) => <i key={i} data-by={s.by === 'Mobius' ? 'mobius' : undefined} data-named={s.name ? '' : undefined} style={{ ['--i' as string]: last ? i / last : 1 } as CSSProperties} />)}
              <input ref={range} type="range" min={0} max={last} step={1} value={index} aria-label="Moment" aria-valuetext={story ? `${when}, ${story}` : when} onChange={(e) => setAt(Number(e.target.value))} />
            </div>
            <span>Now</span>
          </div>
        )}
      </div>, over)}
    </>
  );
}

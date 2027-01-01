/** The design as it is kept: its pages, its history, the libraries it uses, and every change to it. */
import { useMemo, useState, useCallback, useEffect, useRef } from 'react';
import { pageKey } from '../../../common/library/useNotes';
import { changedIds, pagesOf, type DesignFrame, pageOf, parseDesign, type DesignDoc, pinned, typeOf, fontStack, tidyGroups, layoutFrame, writeDesign } from '../design-format';
import { onCommand } from '../../../common/basics/commands';
import { useUndo } from '../../../common/basics/useUndo';
import { wrapText } from '../design-export';
import { shiftRuns, fitText } from '../design-text';
import { useDesignReview, type Library, textMeasure, sameType } from './parts';
import type { WithDesignState } from './useDesignState';

export function useDesignFile(w: WithDesignState) {
  const {
    designs, review, doc, selected, pointsOf, setPointsOf, made,
  } = w;
  const file = designs.page ? `designs/${designs.page.path}` : null;
  const { before, keep, discard } = useDesignReview(review, file, designs.page?.base);
  const changed = useMemo(() => (doc && before !== undefined ? changedIds(before, doc) : new Set<string>()), [doc, before]);
  const one = selected.length === 1 ? selected[0]! : null;
  // The page shown: its frames are the canvas and the layer list.
  const [pageId, setPageId] = useState<string | null>(null);
  const pages = doc ? pagesOf(doc) : [];
  const page = pages.find((p) => p.id === pageId)?.id ?? pages[0]?.id ?? 'p1';
  const onPage = useCallback((f: DesignFrame) => !!doc && pageOf(doc, f) === page, [doc, page]);
  const shownFrames = useMemo(() => (doc ? doc.frames.filter(onPage) : []), [doc, onPage]);
  // Points are shown for the one path picked; picking anything else puts them away.
  useEffect(() => { if (pointsOf && one !== pointsOf) setPointsOf(null); }, [one, pointsOf]);
  // Frames Mobius added in its change: when there are several (three takes), each can be kept alone or dropped.
  const takes = useMemo(() => (doc && before ? doc.frames.filter((f) => !before.frames.some((b) => b.id === f.id)).map((f) => f.id) : []), [doc, before]);

  const history = useUndo('design', pageKey(designs.page), designs.text, designs.edit);
  // The other designs shared as libraries, read again when any design changes.
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [libraryEdits, setLibraryEdits] = useState(0);
  useEffect(() => {
    // Read again when another design changes here, or when the window comes back (it may have changed elsewhere).
    const again = () => setLibraryEdits((n) => n + 1);
    window.addEventListener('focus', again);
    const off = window.mobius.designs?.onChanged((c) => { if (c.path !== designs.page?.path) again(); });
    const offWays = window.mobius.ways?.onChanged(again);
    return () => { window.removeEventListener('focus', again); off?.(); offWays?.(); };
  }, [designs.page?.path]);
  const allPages = designs.notebooks.flatMap((n) => n.pages);
  const pagesKey = allPages.map((p) => `${p.path}:${p.modified}`).join('|');
  useEffect(() => {
    const api = window.mobius.designs;
    if (!api) return undefined;
    let gone = false;
    const others = allPages.filter((p) => p.path !== designs.page?.path).slice(0, 200);
    void Promise.all(others.map(async (p): Promise<Library | null> => {
      const got = await api.read(p.path).catch(() => null);
      if (!got || !('content' in got)) return null;
      const r = parseDesign(got.content);
      return 'doc' in r && r.doc.library ? { path: p.path, title: p.title, doc: r.doc } : null;
    })).then((list) => { if (!gone) setLibraries(list.filter((l): l is Library => l !== null)); });
    return () => { gone = true; };
  }, [pagesKey, designs.page?.path, libraryEdits]); // eslint-disable-line react-hooks/exhaustive-deps
  /** What is being slid or picked right now, so all of one slide is one step of Undo. */
  const typingNow = useRef<string | null>(null);
  const settled = useCallback(() => { typingNow.current = null; }, []);
  const change = useCallback((fn: (d: DesignDoc) => void, typing?: string) => {
    if (!doc) return;
    const next = structuredClone(doc);
    fn(next);
    // A frame made here is on the page shown.
    const first = pagesOf(next)[0]!.id;
    if (page !== first) for (const f of next.frames) if (!doc.frames.some((x) => x.id === f.id) && !f.page) f.page = page;
    // A frame resized: its layers keep what their constraints say (those moved in the same change stay where they went).
    const before = new Map(doc.frames.map((f) => [f.id, f]));
    const layersBefore = (f: DesignFrame | undefined) => new Map((f?.children ?? []).map((c) => [c.id, c]));
    for (const f of next.frames) {
      const was = before.get(f.id);
      if (!was || f.layout || (was.w === f.w && was.h === f.h)) continue;
      const olds = layersBefore(was);
      for (const c of f.children) {
        const old = olds.get(c.id);
        if (c.pin && old && old.x === c.x && old.y === c.y && old.w === c.w && old.h === c.h) Object.assign(c, pinned(c, was, f));
      }
    }
    // Text: its parts set apart follow what was typed, and a box that follows its words is fitted to them. Sizing it by
    // hand ends that: a wider auto-width box wraps (auto height), a taller one keeps its size.
    const measure = textMeasure();
    // Only text that changed is measured again: a big design has thousands of text layers.
    const stylesSame = JSON.stringify(doc.textStyles ?? []) === JSON.stringify(next.textStyles ?? []);
    for (const f of next.frames) {
      const was = before.get(f.id);
      const olds = layersBefore(was);
      for (const c of f.children) {
        if (c.type !== 'text') continue;
        const old = olds.get(c.id);
        if (old && old.text !== c.text && JSON.stringify(old.runs) === JSON.stringify(c.runs)) { const runs = shiftRuns(old.text, c.text, c.runs); if (runs) c.runs = runs; else delete c.runs; }
        if (old && c.autoSize && old.autoSize === c.autoSize) {
          if (c.h !== old.h) delete c.autoSize;
          else if (c.w !== old.w && c.autoSize === 'width') c.autoSize = 'height';
        }
        if (c.autoSize && measure && !(stylesSame && old && sameType(old, c))) {
          const t = typeOf(c, next);
          const font = `${t.weight} ${t.size}px ${fontStack(t.font)}`;
          const m = (x: string) => measure(x, font) + t.letter * x.length;
          fitText(c, next, m, (x, w) => wrapText(x, w, m));
        }
      }
    }
    // Auto layout frames place their layers again after any change.
    for (const f of next.frames) {
      // A group with no layers left is gone.
      tidyGroups(f);
      layoutFrame(f);
    }
    const text = writeDesign(next);
    made.current = { text, doc: next };
    history.record(designs.text, text, typing !== undefined && typing === typingNow.current);
    typingNow.current = typing ?? null;
    designs.edit(text);
  }, [doc, designs, history, page]);
  const dropTake = (id: string) => change((d) => { d.frames = d.frames.filter((f) => f.id !== id); });
  const keepTake = (id: string) => { change((d) => { d.frames = d.frames.filter((f) => f.id === id || !takes.includes(f.id)); }); void keep(); };
  const historyNow = useRef(history);
  historyNow.current = history;
  useEffect(() => {
    const offUndo = onCommand('undo', () => void historyNow.current.undo());
    const offRedo = onCommand('redo', () => void historyNow.current.redo());
    return () => { offUndo(); offRedo(); };
  }, []);
  return {
    keep, discard, changed, one, setPageId, pages, page, shownFrames, takes, history, libraries, change, settled, dropTake,
    keepTake,
  };
}

export type WithDesignFile = WithDesignState & ReturnType<typeof useDesignFile>;

import { createPortal } from 'react-dom';
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Button, Checkbox, Dialog, Select, Slider } from '../../ui';
import { afterPaint } from '../../ui/frame';
import { MARGINS, MAX_COLUMNS, MAX_PRINT, MIN_COLUMNS, PAPERS, PRINT_DPI, pagesWords, printPages, readPrintSettings, type PrintPage, type PrintSettings } from './photo-print';

/** A photo drawn with its edits, at most `max` pixels on its longer side (`small`: from its small copy). */
export type DrawPhoto = (path: string, max: number, small: boolean) => Promise<{ url: string; w: number; h: number } | null>;

const PRINT_KEY = 'mobius.photos.print';
/** How many pages the sheet shows; the rest are counted. */
const SHOWN_PAGES = 12;
/** Pixels on a preview picture's longer side. */
const PREVIEW_MAX = 480;
/** Height of a page in the preview, in pixels: larger when there is only one. */
const previewH = (pages: number) => (pages === 1 ? 380 : 250);

const pct = (v: number, of: number) => `${(v / of) * 100}%`;

/** One page: its photos at their places, as fractions of it, so the same page serves the preview and the paper. */
function Page({ page, n, src, names, style }: { page: PrintPage; n: number; src: (index: number) => string | undefined; names: readonly string[]; style: CSSProperties }) {
  return (
    <div className="photo-print-page" style={style} aria-label={`Page ${n + 1}`} role="img">
      {page.photos.map((p) => {
        const url = src(p.index);
        return (
          <Fragment key={p.index}>
            <div className="photo-print-cell" style={{ left: pct(p.at.x, page.w), top: pct(p.at.y, page.h), width: pct(p.at.w, page.w), height: pct(p.at.h, page.h) }}>
              {url && <img alt="" src={url} style={{ left: `${(-p.crop.x / p.crop.w) * 100}%`, top: `${(-p.crop.y / p.crop.h) * 100}%`, width: `${100 / p.crop.w}%`, height: `${100 / p.crop.h}%` }} />}
            </div>
            {p.name && <div className="photo-print-name" style={{ left: pct(p.name.x, page.w), top: pct(p.name.y, page.h), width: pct(p.name.w, page.w), height: pct(p.name.h, page.h), fontSize: `${(0.1 / page.w) * 100}cqw` }}>{names[p.index]}</div>}
          </Fragment>
        );
      })}
    </div>
  );
}

/**
 * Photo's Print sheet (Lightroom's Print module, kept small): the paper, one photo to a page or a contact sheet, the
 * margin and names, with the pages shown as they will come out. Print draws each photo sharp enough for its place and
 * hands the pages to the system's print dialog, which can also save them as a PDF.
 */
export function PrintSheet({ items, draw, onClose }: { items: readonly { path: string; name: string }[]; draw: DrawPhoto; onClose: () => void }) {
  const [settings, setSettingsState] = useState<PrintSettings>(() => { try { return readPrintSettings(JSON.parse(window.localStorage.getItem(PRINT_KEY) ?? 'null')); } catch { return readPrintSettings(null); } });
  const set = (s: Partial<PrintSettings>) => setSettingsState((was) => {
    const now = { ...was, ...s };
    try { window.localStorage.setItem(PRINT_KEY, JSON.stringify(now)); } catch { /* Not kept. */ }
    return now;
  });
  // The latest drawer and way out, so neither restarts the work when the page behind draws again.
  const drawer = useRef(draw);
  drawer.current = draw;
  const close = useRef(onClose);
  close.current = onClose;
  const listKey = items.slice(0, MAX_PRINT).map((p) => `${p.path}\n${p.name}`).join('\n');
  const list = useMemo(() => items.slice(0, MAX_PRINT), [listKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Small pictures for the preview, drawn one after another; their shapes lay out the pages.
  const [previews, setPreviews] = useState<ReadonlyMap<string, { url: string; w: number; h: number } | null>>(new Map());
  const drawn = useRef(new Set<string>());
  useEffect(() => {
    let live = true;
    void (async () => {
      for (const p of list) {
        if (!live) return;
        if (drawn.current.has(p.path)) continue;
        drawn.current.add(p.path);
        const got = await drawer.current(p.path, PREVIEW_MAX, true).catch(() => null);
        if (!live) { drawn.current.delete(p.path); return; }
        setPreviews((m) => new Map(m).set(p.path, got));
      }
    })();
    return () => { live = false; };
  }, [list]);
  const sizes = list.map((p) => previews.get(p.path) ?? { w: 3, h: 2 });
  const pages = printPages(sizes, settings);
  const names = list.map((p) => p.name);
  const ready = list.every((p) => previews.has(p.path));

  // Printing: every photo drawn for its place, then the pages put under the window and the print dialog opened.
  const [busy, setBusy] = useState<string | null>(null);
  const [printing, setPrinting] = useState<{ pages: PrintPage[]; urls: Map<number, string> } | null>(null);
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);
  const print = async () => {
    const urls = new Map<number, string>();
    const placed = pages.flatMap((pg) => pg.photos);
    for (const [i, p] of placed.entries()) {
      if (!live.current) return;
      setBusy(`Preparing photo ${i + 1} of ${placed.length}…`);
      const need = Math.ceil(Math.max(p.at.w / p.crop.w, p.at.h / p.crop.h) * PRINT_DPI);
      const got = await drawer.current(list[p.index]!.path, need, false).catch(() => null);
      const url = got?.url ?? previews.get(list[p.index]!.path)?.url;
      if (url) urls.set(p.index, url);
    }
    if (live.current) setPrinting({ pages, urls });
  };
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!printing) return undefined;
    let gone = false;
    const imgs = [...(sheet.current?.querySelectorAll('img') ?? [])];
    let stop = () => {};
    void Promise.all(imgs.map((i) => i.decode().catch(() => {}))).then(() => {
      if (gone) return;
      stop = afterPaint(() => {
        window.print();
        setPrinting(null);
        setBusy(null);
        close.current();
      });
    });
    return () => { gone = true; stop(); };
  }, [printing]);

  const sizesIn = printing ? [...new Set(printing.pages.map((p) => `${p.w}x${p.h}`))] : [];
  const pageName = (p: PrintPage) => `photo-print-${sizesIn.indexOf(`${p.w}x${p.h}`)}`;
  return (
    <>
      <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }} title="Print" wide className="photo-print-sheet"
        description={items.length > MAX_PRINT ? `The first ${MAX_PRINT} of ${items.length} photos.` : items.length === 1 ? '1 photo.' : `${items.length} photos.`}
        actions={<>
          <span className="photo-print-count" aria-live="polite">{busy ?? pagesWords(pages.length, settings.paper)}</span>
          <Button onClick={onClose} disabled={!!busy}>Cancel</Button>
          <Button kind="primary" disabled={!!busy || !ready || list.length === 0} onClick={() => void print()}>Print…</Button>
        </>}>
        <div className="photo-print-body">
          <div className="photo-print-fields">
            <Select label="Paper" value={settings.paper} choices={PAPERS.map((p) => ({ value: p.id, label: p.name }))} onChange={(v: string) => set({ paper: v })} />
            <Select label="Layout" value={settings.layout} choices={[{ value: 'one', label: 'One photo per page' }, { value: 'sheet', label: 'Contact sheet' }]} onChange={(v: string) => set({ layout: v === 'sheet' ? 'sheet' : 'one' })} />
            {settings.layout === 'one'
              ? <Select label="Photo" value={settings.fit} choices={[{ value: 'fit', label: 'Whole photo' }, { value: 'fill', label: 'Fill the page' }]} onChange={(v: string) => set({ fit: v === 'fill' ? 'fill' : 'fit' })} />
              : <Slider label="Across" value={settings.columns} min={MIN_COLUMNS} max={MAX_COLUMNS} step={1} onChange={(v) => set({ columns: v })} />}
            <Select label="Margin" value={String(settings.margin)} choices={MARGINS.map((m) => ({ value: String(m.value), label: m.label }))} onChange={(v: string) => set({ margin: Number(v) })} />
            <Checkbox label="Names under photos" checked={settings.names} onChange={(v) => set({ names: v })} />
          </div>
          <div className="photo-print-preview" aria-label="Pages">
            {pages.slice(0, SHOWN_PAGES).map((pg, n) => (
              <Page key={n} page={pg} n={n} names={names} src={(i) => previews.get(list[i]!.path)?.url} style={{ width: `${(previewH(pages.length) * pg.w) / pg.h}px`, height: `${previewH(pages.length)}px` }} />
            ))}
            {pages.length > SHOWN_PAGES && <p className="photo-print-more">and {pages.length - SHOWN_PAGES} more {pages.length - SHOWN_PAGES === 1 ? 'page' : 'pages'}</p>}
          </div>
        </div>
      </Dialog>
      {printing && createPortal(
        <div className="photo-print" ref={sheet}>
          <style>{sizesIn.map((s, i) => { const [w, h] = s.split('x'); return `@page photo-print-${i} { size: ${w}in ${h}in; margin: 0; }`; }).join('\n')}</style>
          {printing.pages.map((pg, n) => (
            <Page key={n} page={pg} n={n} names={names} src={(i) => printing.urls.get(i)} style={{ width: `${pg.w}in`, height: `${pg.h}in`, page: pageName(pg) } as CSSProperties} />
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}

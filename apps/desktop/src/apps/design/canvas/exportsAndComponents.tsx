/** Exports, and components with their copies. */
import { pictureFile, type Parcel } from '../../../common/between/handing';
import { bringIn } from '../design-library';
import { makeComponent, copyOf, componentOf, detach } from '../design-format';
import { drawFrame, loadPictures, exportLayer, EXPORT_ALBUM, exportTokens, type ImageFormat, exportFrame, exportSvg, exportPdf, measurer } from '../design-export';
import { frameReact } from '../design-react';
import { frameSvg } from '../design-svg';
import { findNode, type Library } from './parts';
import type { WithCanvasPresses } from './canvasPresses';

export function exportsAndComponents(w: WithCanvasPresses) {
  const {
    doc, setExported, pictures, exportScale, exportFormat, designs, setNotice, onOpenInCode, selected, shownFrames,
    setPresenting, picked, change, setSelected, showBox,
  } = w;
  /** Draws the frame and saves it as a PNG in Photo's Design exports album. */
  /** A layer alone as a PNG into Photo, at the export size. */
  const exportLayerPng = async (frameId: string, id: string) => {
    const f = doc.frames.find((x) => x.id === frameId);
    if (!f) return;
    setExported({ frame: id, text: 'Exporting…' });
    const done = await loadPictures(pictures).then((loaded) => exportLayer(doc, f, id, exportScale, loaded, exportFormat)).catch((e: unknown) => ({ error: e instanceof Error ? e.message : 'The picture could not be saved.' }));
    setExported('error' in done ? { frame: id, text: done.error, bad: true } : { frame: id, text: `Saved to Photo › ${EXPORT_ALBUM} as ${done.path.slice(EXPORT_ALBUM.length + 1)}` });
  };
  /** The design's styles saved beside it as CSS and JSON tokens. */
  const saveTokens = async () => {
    const path = designs.page?.path;
    if (!path) return;
    const name = (path.split('/').pop() ?? 'Design').replace(/\.json$/i, '');
    const done = await exportTokens(doc, path, name).catch((e: unknown) => ({ error: e instanceof Error ? e.message : 'The tokens could not be saved.' }));
    setNotice('error' in done ? done.error : `Saved beside the design as ${name} tokens.css and .json`);
  };
  /** A frame as a picture for another app ("Use in…"). */
  const frameParcel = (id: string): Parcel | null => {
    const f = doc.frames.find((x) => x.id === id), path = designs.page?.path;
    if (!f || !path) return null;
    return { from: { title: f.name, path: `designs/${path}` }, picture: async () => pictureFile(drawFrame(doc, f, 2, getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif', await loadPictures(pictures)), f.name) };
  };
  const exportPng = async (id: string, format: ImageFormat = exportFormat) => {
    const f = doc.frames.find((x) => x.id === id);
    if (!f) return;
    setExported({ frame: id, text: 'Exporting…' });
    const done = await loadPictures(pictures).then((loaded) => exportFrame(doc, f, exportScale, loaded, format)).catch((e: unknown) => ({ error: e instanceof Error ? e.message : 'The picture could not be saved.' }));
    setExported('error' in done ? { frame: id, text: done.error, bad: true } : { frame: id, text: `Saved to Photo › ${EXPORT_ALBUM} as ${done.path.slice(EXPORT_ALBUM.length + 1)}` });
  };
  /** Saves frames beside the design as an SVG (one frame) or a PDF (a page each), and says where. */
  const exportAs = async (kind: 'svg' | 'pdf', ids: readonly string[], name?: string) => {
    const frames = doc.frames.filter((f) => ids.includes(f.id));
    const path = designs.page?.path;
    if (frames.length === 0 || !path) return;
    const at = frames[0]!.id;
    setExported({ frame: at, text: 'Exporting…' });
    const done = await (kind === 'svg' ? exportSvg(doc, frames[0]!, path, pictures) : loadPictures(pictures).then((loaded) => exportPdf(doc, frames, name ?? frames[0]!.name, path, loaded)))
      .catch((e: unknown) => ({ error: e instanceof Error ? e.message : 'The file could not be saved.' }));
    const msg = 'error' in done ? done.error : `Saved beside the design as ${done.path.split('/').pop()}`;
    setExported('error' in done ? { frame: at, text: msg, bad: true } : { frame: at, text: msg });
    setNotice(msg);
  };
  /** Copies a frame as SVG, to paste into another app. */
  const copySvg = async (id: string) => {
    const f = doc.frames.find((x) => x.id === id);
    if (!f) return;
    await navigator.clipboard.writeText(frameSvg(doc, f, pictures, measurer())).then(() => setNotice(`Copied ${f.name} as SVG`), () => setNotice('The SVG could not be copied.'));
  };
  /** A frame as a React component: copied, or opened in Code. */
  const asReact = async (id: string, to: 'copy' | 'code') => {
    const f = doc.frames.find((x) => x.id === id);
    if (!f) return;
    const made = frameReact(doc, f);
    if (to === 'copy') { await navigator.clipboard.writeText(made.text).then(() => setNotice(`Copied ${f.name} as React`), () => setNotice('The code could not be copied.')); return; }
    const wrong = onOpenInCode ? await onOpenInCode(made.file, made.text, (designs.page?.path.split('/').pop() ?? 'Design').replace(/\.json$/i, '')) : 'Code is not available.';
    if (wrong) setNotice(wrong);
  };
  /** Where Present starts: the frame picked (or the one a picked layer is in), else the page's first. */
  const presentStart = (): string | null => findNode(doc, selected[0] ?? null)?.frame.id ?? shownFrames.find((f) => !f.component)?.id ?? shownFrames[0]?.id ?? null;
  const present = () => { const s = presentStart(); if (s) setPresenting(s); };
  /** Ctrl+Alt+K: the picked layers become a component, with a copy left where they were. */
  const createComponent = () => {
    const nodes = picked.filter((a) => a.node.type !== 'instance');
    if (nodes.length === 0) return;
    // Named after its biggest layer: a button's background, a card's panel.
    const name = [...nodes].sort((x, y) => y.node.w * y.node.h - x.node.w * x.node.h)[0]!.node.name;
    let made: { component: string; copy: string } | null = null;
    change((d) => { made = makeComponent(d, nodes[0]!.frame.id, nodes.filter((a) => a.frame.id === nodes[0]!.frame.id).map((a) => a.node.id), name); });
    if (made) setSelected([(made as { copy: string }).copy]);
  };
  /** A new copy of a component in the middle of the first frame that is not a component. */
  /** A copy of a component placed in the picked frame (or the page's first): one of this design's, or a library's, brought in first. */
  const insertCopy = (componentId: string, lib?: Library) => {
    let id: string | null = null;
    change((d) => {
      const mainId = lib ? bringIn(d, lib.doc, lib.path, componentId) : componentId;
      const main = d.frames.find((f) => f.id === mainId);
      const here = findNode(d, selected[0] ?? null)?.frame;
      const into = here && !here.component ? here : d.frames.find((f) => !f.component && shownFrames.some((x) => x.id === f.id)) ?? d.frames.find((f) => !f.component);
      if (!main || !into) return;
      const copy = copyOf(d, main, (into.w - main.w) / 2, (into.h - main.h) / 2);
      into.children.push(copy);
      id = copy.id;
    });
    if (id) setSelected([id]);
  };
  const goToComponent = (copyId: string) => {
    const n = findNode(doc, copyId)?.node;
    const main = n && componentOf(doc, n);
    if (!main) return;
    setSelected([main.id]);
    showBox(main, 2);
  };
  const detachCopy = (copyId: string) => {
    let ids: string[] = [];
    change((d) => { ids = detach(d, copyId); });
    setSelected(ids);
  };
  return {
    exportLayerPng, saveTokens, exportPng, exportAs, copySvg, asReact, presentStart, present, createComponent,
    insertCopy, goToComponent, detachCopy, frameParcel,
  };
}

export type WithExportsAndComponents = WithCanvasPresses & ReturnType<typeof exportsAndComponents>;

/** Pictures, SVG and React brought in by a paste, a drop or a file, and the page as a website. */
import { useState, useEffect, useMemo, useRef } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { freshId, nextFramePlace, pageOf } from '../design-format';
import { readSvg, placeSvg } from '../design-svg-import';
import { reactToFrame } from '../design-react-import';
import { pictureFromUrl } from '../../../common/media/picture';
import { SITE_WIDTHS, useDesignSite } from '../DesignSite';
import { findNode, IMAGE_TYPES, readPicture, textMeasure } from './parts';
import type { WithDrawing } from './useDrawing';

export function usePlacing(w: WithDrawing) {
  const {
    designs, doc, newLook, part, page, frameAt, one, shownFrames, setSelected, setTool, change, onAskMobius, copied,
  } = w;
  /** The design's pictures, as `data:` addresses to draw, by the `src` each image layer keeps. */
  const [pictures, setPictures] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  /** The layer being given a web address, before it has one. */
  const [addressFor, setAddressFor] = useState<string | null>(null);
  const [siteWidth, setSiteWidth] = useState<number>(SITE_WIDTHS.computer);
  useEffect(() => { if (!notice) return undefined; const t = window.setTimeout(() => setNotice(null), 4000); return () => window.clearTimeout(t); }, [notice]);
  const pagePath = designs.page?.path ?? null;
  const wanted = useMemo(() => [...new Set((doc?.frames ?? []).flatMap((f) => f.children).filter((n) => n.type === 'image' && n.src).map((n) => n.src!))].sort().join('\n'), [doc]);
  useEffect(() => {
    const asset = window.mobius.designs?.asset;
    if (!pagePath || !asset || !wanted) return undefined;
    let live = true;
    for (const src of wanted.split('\n')) {
      if (pictures[src]) continue;
      void asset(pagePath, src).then((r) => { if (live && r && !isNotesFailure(r)) setPictures((was) => ({ ...was, [src]: r.dataUrl })); }).catch(() => undefined);
    }
    return () => { live = false; };
  }, [pagePath, wanted]); // eslint-disable-line react-hooks/exhaustive-deps
  const siteOn = newLook && part === 'site';
  const site = useDesignSite(siteOn, doc, page, pictures, pagePath, setNotice);
  const pickFile = useRef<HTMLInputElement>(null);
  /**
   * Pictures put on the canvas (picked, pasted or dropped): each is kept beside the design and becomes an image layer
   * at its own size, made smaller to fit the frame, centred where it was dropped or in the frame.
   */
  const placePictures = async (files: readonly File[], at?: { x: number; y: number }) => {
    const attach = window.mobius.designs?.attach;
    if (!doc || !pagePath) return;
    if (!attach) { setNotice('Adding pictures needs the Mobius app.'); return; }
    const frame = (at ? frameAt(doc, at.x, at.y) : null) ?? findNode(doc, one)?.frame ?? shownFrames.find((f) => !f.component) ?? shownFrames[0];
    if (!frame) { setNotice('Make a frame first, then add the picture to it.'); return; }
    // SVG comes in as layers you can change; one that has no shapes Design can read is placed as a picture.
    const vectors: string[] = [];
    const pics: File[] = [];
    for (const file of files.filter((f) => IMAGE_TYPES.test(f.type))) {
      const text = file.type === 'image/svg+xml' ? await file.text().catch(() => '') : '';
      const ids = text ? placeSvgText(text, at, file.name.replace(/\.svg$/i, '')) : null;
      if (ids) vectors.push(...ids); else pics.push(file);
    }
    if (pics.length === 0 && vectors.length) { setSelected(vectors); setTool('move'); return; }
    if (pics.length === 0) { setNotice('That is not a picture Design can show (PNG, JPEG, GIF, WebP or SVG).'); return; }
    const placed: { src: string; name: string; w: number; h: number; dataUrl: string }[] = [];
    for (const file of pics.slice(0, 20)) {
      const pic = await readPicture(file).catch(() => null);
      if (!pic) continue;
      const saved = await attach(pagePath, file.name || 'Picture.png', pic.base64).catch(() => null);
      if (!saved || isNotesFailure(saved)) { setNotice((saved && isNotesFailure(saved) && saved.message) || 'The picture could not be kept with the design.'); continue; }
      placed.push({ src: saved.ref, name: (file.name || 'Image').replace(/\.[a-z0-9]+$/i, '').slice(0, 80) || 'Image', w: pic.w, h: pic.h, dataUrl: pic.dataUrl });
    }
    if (placed.length === 0) return;
    setPictures((was) => ({ ...was, ...Object.fromEntries(placed.map((p) => [p.src, p.dataUrl])) }));
    const ids: string[] = [];
    change((d) => {
      const f = d.frames.find((x) => x.id === frame.id);
      if (!f) return;
      placed.forEach((p, i) => {
        const fit = Math.min(1, (f.w * 0.6) / p.w, (f.h * 0.6) / p.h);
        const w = Math.max(1, Math.round(p.w * fit)), h = Math.max(1, Math.round(p.h * fit));
        const cx = at ? at.x - f.x : f.w / 2, cy = at ? at.y - f.y : f.h / 2;
        const id = freshId(d, 'n');
        f.children.push({ id, type: 'image', name: p.name, src: p.src, x: Math.round(cx - w / 2 + i * 16), y: Math.round(cy - h / 2 + i * 16), w, h, fill: 'transparent', radius: 0, opacity: 1, text: '', size: 16, weight: 400, color: '#1d1d1f', align: 'left', stroke: 'transparent', strokeWidth: 0 });
        ids.push(id);
      });
    });
    setSelected([...vectors, ...ids]);
    setTool('move');
  };
  /** SVG text (pasted, or from a file) placed as layers in the frame under `at` or the picked one. Returns their ids. */
  const placeSvgText = (text: string, at?: { x: number; y: number }, name?: string): string[] | null => {
    if (!doc) return null;
    const frame = (at ? frameAt(doc, at.x, at.y) : null) ?? findNode(doc, one)?.frame ?? shownFrames.find((f) => !f.component) ?? shownFrames[0];
    if (!frame || !readSvg(text)) return null;
    let ids: string[] | null = null;
    change((d) => {
      const f = d.frames.find((x) => x.id === frame.id);
      if (f) ids = placeSvg(d, f, text, at ? { x: at.x - f.x, y: at.y - f.y } : undefined, name || 'Vector');
    });
    return ids;
  };
  /** A React component's code made into a new frame of layers beside the others on this page. */
  const importReact = (text: string, name?: string): boolean => {
    if (!doc) return false;
    let made: ReturnType<typeof reactToFrame> | null = null;
    const measure = textMeasure() ?? ((s: string, font: string) => s.length * (Number(/(\d+)px/.exec(font)?.[1]) || 16) * 0.55);
    change((d) => { made = reactToFrame(d, text, nextFramePlace({ ...d, frames: d.frames.filter((x) => pageOf(d, x) === page) }), measure, name); });
    const got = made as ReturnType<typeof reactToFrame> | null;
    if (!got || 'error' in got) { setNotice(got?.error ?? 'That code could not be read.'); return false; }
    setSelected([got.frame]);
    setTool('move');
    setNotice(got.skipped ? `Made a frame from the component. ${got.skipped === 1 ? 'One part' : `${got.skipped} parts`} worked out as the code runs (a condition, a list or a prop) could not be read and ${got.skipped === 1 ? 'was' : 'were'} left out.` : 'Made a frame from the component.');
    return true;
  };
  const reactFile = useRef<HTMLInputElement>(null);
  /** A picture layer (a screenshot) sent to Mobius to be rebuilt as layers over it. */
  const rebuildPicture = async (id: string) => {
    const found = doc ? findNode(doc, id) : null;
    const node = found?.node;
    if (!found || !node || node.type !== 'image' || !onAskMobius) return;
    const src = node.src ? pictures[node.src] : undefined;
    const picture = src ? await pictureFromUrl(src) : null;
    if (!picture) { setNotice('That picture could not be read.'); return; }
    onAskMobius('Rebuild the picture as layers', `The attached picture is the picture layer "${node.name}" (id ${node.id}) in the frame "${found.frame.name}" of this design, at x ${node.x}, y ${node.y}, ${node.w} by ${node.h}. It is most likely a screenshot of an app or web page. Rebuild what it shows as editable layers in that frame, over the picture, each at the same place and size as in the picture scaled to the layer's box: text as text layers with matching size, weight, color and alignment; boxes, cards, buttons and fields as rectangles with their fill, corner radius and border; round things as ellipses; icons as simple paths or shapes. Use the design's color and text styles where they match, add colors used more than once as styles, group each card or row with a clear name, and give everything new ids. Then hide the picture layer (hidden: true) and keep every other layer as it is. In your reply, say in one line what you rebuilt, in words a designer uses: no ids, coordinates or color codes.`, [picture]);
  };
  const placeRef = useRef(placePictures);
  const svgRef = useRef(placeSvgText);
  const reactRef = useRef(importReact);
  reactRef.current = importReact;
  svgRef.current = placeSvgText;
  placeRef.current = placePictures;
  // A picture pasted from another app. Layers copied here are pasted by Ctrl+V itself, until the window is left.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (!t?.closest('.design-page') && t !== document.body) return;
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      if (files.length === 0) {
        // SVG copied as text (from a code editor, or an icon site's Copy SVG) comes in as layers.
        const text = e.clipboardData?.getData('text/plain') ?? '';
        // A React component's code comes in as a frame of layers.
        if (!/^\s*<svg[\s>]/i.test(text) && /(return|=>)\s*\(?\s*<[A-Za-z]/.test(text) && /function\s+[A-Z]|const\s+[A-Z]\w*\s*=/.test(text)) { e.preventDefault(); reactRef.current(text); return; }
        if (!/<svg[\s>]/i.test(text)) return;
        e.preventDefault();
        const ids = svgRef.current(text);
        if (ids) { setSelected(ids); setTool('move'); } else setNotice('That SVG has no shapes Design can read, or there is no frame to put it in.');
        return;
      }
      e.preventDefault();
      void placeRef.current(files);
    };
    const onBlur = () => { copied.current = null; };
    window.addEventListener('paste', onPaste);
    window.addEventListener('blur', onBlur);
    return () => { window.removeEventListener('paste', onPaste); window.removeEventListener('blur', onBlur); };
  }, []);
  return {
    pictures, notice, setNotice, addressFor, setAddressFor, siteWidth, setSiteWidth, siteOn, site, pickFile,
    placePictures, importReact, reactFile, rebuildPicture,
  };
}

export type WithPlacing = WithDrawing & ReturnType<typeof usePlacing>;

import { useEffect, useMemo, useRef, useState } from 'react';
import { isNotesFailure } from '@mobius/shared';
import type { DesignDoc, DesignSite as SiteWords } from './design-format';
import { measurer } from './design-export';
import { buildSite, type Site, type SitePicture } from './design-site';
import { lookAt, pastTheEdge, sitePictures, siteFiles, TRIED } from './design-site-save';
import { Button } from '../../ui';

/**
 * Design's Website part: the page of the design as the website it would be, on a computer and a phone side by side,
 * and beside it what the site is called, its pages, what is still wrong with it, and Save website.
 */
export type SiteWidth = number;
export const SITE_WIDTHS = { computer: 1280, tablet: 834, phone: 390 } as const;
const NARROWEST = 320, WIDEST = 2560;

export interface SiteState {
  site: Site | null;
  /** The page looked at, by its file. */
  file: string;
  setFile: (file: string) => void;
  html: string;
  /** What reaches past the edge, and at which width: null while it is being tried, empty when everything fits. */
  past: { page: string; width: number; what: string }[] | null;
  saved: { folder: string } | null;
  busy: boolean;
  save: () => Promise<string | null>;
  /** The hidden frame each page is tried in. */
  trial: React.ReactNode;
}

/** The website of the design's page, made again a moment after each change while `on`. */
export function useDesignSite(on: boolean, doc: DesignDoc | null, page: string | null, urls: Readonly<Record<string, string>>, path: string | null, say: (words: string) => void): SiteState {
  const [pictures, setPictures] = useState<Record<string, SitePicture>>({});
  const [site, setSite] = useState<Site | null>(null);
  const [file, setFile] = useState('index.html');
  const [past, setPast] = useState<SiteState['past']>(null);
  const [saved, setSaved] = useState<{ folder: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const measure = useMemo(() => measurer(), []);
  useEffect(() => {
    if (!on) return undefined;
    let live = true;
    void sitePictures(urls).then((p) => { if (live) setPictures(p); });
    return () => { live = false; };
  }, [on, urls]);
  useEffect(() => {
    if (!on || !doc) return undefined;
    const t = window.setTimeout(() => {
      setSite(buildSite(doc, page, { pictures, inline: urls, measure, ...(path ? { name: path.split('/').pop()!.replace(/\.json$/i, '') } : {}) }));
      setPast(null);
    }, 120);
    return () => window.clearTimeout(t);
  }, [on, doc, page, pictures, urls, measure, path]);
  useEffect(() => {
    if (!on || !path) return undefined;
    let live = true;
    setSaved(null);
    void window.mobius.designs?.site?.(path).then((s) => { if (live) setSaved(s); }).catch(() => undefined);
    return () => { live = false; };
  }, [on, path]);
  const here = site?.pages.some((p) => p.file === file) ? file : site?.pages[0]?.file ?? '';
  const html = useMemo(() => (site && here ? lookAt(site, here, pictures, urls) : ''), [site, here, pictures, urls]);

  const save = async (): Promise<string | null> => {
    const api = window.mobius.designs?.saveSite;
    if (!site || !path) return null;
    if (!api) { say('Saving a website needs the Mobius app.'); return null; }
    setBusy(true);
    try {
      const done = await api(path, site.name, await siteFiles(site, pictures, urls));
      if (isNotesFailure(done)) { say(done.message); return null; }
      setSaved({ folder: done.folder });
      say(done.kept.length ? `Saved in ${done.folder}. What you had changed there is kept as ${done.kept.join(', ')}.` : `Saved in ${done.folder}.`);
      return done.folder;
    } catch (e) {
      say(`The website could not be saved: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    } finally { setBusy(false); }
  };
  const trial = on && site && past === null ? <Trial key={JSON.stringify(site.pages.map((p) => p.file))} site={site} pictures={pictures} urls={urls} onDone={setPast} /> : null;
  return { site, file: here, setFile, html, past, saved, busy, save, trial };
}

/** Each page tried at every width in a frame nobody sees, one at a time. */
function Trial({ site, pictures, urls, onDone }: { site: Site; pictures: Readonly<Record<string, SitePicture>>; urls: Readonly<Record<string, string>>; onDone: (past: { page: string; width: number; what: string }[]) => void }) {
  const [at, setAt] = useState(0);
  const found = useRef<{ page: string; width: number; what: string }[]>([]);
  const page = site.pages[at];
  const html = useMemo(() => (page ? lookAt(site, page.file, pictures, urls) : ''), [site, page, pictures, urls]);
  useEffect(() => { if (!page) onDone(found.current); }, [page, onDone]);
  if (!page) return null;
  return <iframe className="design-site-trial" title="" aria-hidden="true" tabIndex={-1} sandbox="allow-same-origin" srcDoc={html} onLoad={(e) => {
    const frame = e.currentTarget, doc = frame.contentDocument;
    const next = () => setAt((n) => n + 1);
    if (!doc) { next(); return; }
    void Promise.race([doc.fonts.ready, new Promise((done) => window.setTimeout(done, 1500))]).then(() => {
      for (const width of TRIED) {
        frame.style.width = `${width}px`;
        const what = pastTheEdge(doc);
        if (what) { found.current.push({ page: page.name, width, what }); break; }
      }
      next();
    });
  }} />;
}

/** The page in a frame of a device's width, made to fit the room it has. A link in it goes to that page here. */
function Device({ label, width, tall, room, html, onLink }: { label: string; width: number; tall: number; room: number; html: string; onLink: (href: string) => void }) {
  const scale = Math.min(1, room / width);
  const link = useRef(onLink);
  link.current = onLink;
  return (
    <figure className="design-site-device" data-phone={width < 500 || undefined} style={{ width: Math.round(width * scale) }}>
      <figcaption>{label} <span>{width}</span></figcaption>
      <div className="design-site-screen" style={{ height: tall }}>
        <iframe title={`${label}, ${width} wide`} sandbox="allow-same-origin" srcDoc={html} style={{ width, height: Math.round(tall / scale), transform: `scale(${scale})` }}
          onLoad={(e) => e.currentTarget.contentDocument?.addEventListener('click', (c) => {
            const a = (c.target as Element | null)?.closest?.('a[href]');
            if (!a) return;
            c.preventDefault();
            link.current(a.getAttribute('href') ?? '');
          })} />
      </div>
    </figure>
  );
}

export function SiteStage({ state, width, onWidth, say }: { state: SiteState; width: SiteWidth; onWidth: (width: SiteWidth) => void; say: (words: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const read = () => { const s = getComputedStyle(el); setSize({ w: el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight), h: el.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom) }); };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const { site, html, setFile } = state;
  const go = (href: string) => {
    if (site?.pages.some((p) => p.file === href)) setFile(href);
    else if (href) say(`On the website this opens ${href.replace(/^(mailto|tel):/i, '')}.`);
  };
  // The phone stands beside it while there is room for both.
  const gap = 32, two = width > 500 && size.w > 420, phoneRoom = two ? Math.min(SITE_WIDTHS.phone, Math.round(size.w * 0.27)) : 0;
  const room = size.w - (two ? phoneRoom + gap : 0), tall = Math.max(200, size.h - 32);
  const shown = Math.round(width * Math.min(1, room / width));
  const drag = useRef<{ x: number; width: number; scale: number } | null>(null);
  const clampWidth = (w: number) => Math.round(Math.max(NARROWEST, Math.min(WIDEST, w)));
  return (
    <div className="design-site" ref={box} role="region" aria-label="Website">
      {size.w > 0 && html && <>
        <Device label={width > 1000 ? 'Computer' : width > 500 ? 'Tablet' : 'Phone'} width={width} tall={tall} room={room} html={html} onLink={go} />
        <div className="design-site-handle" role="slider" tabIndex={0} aria-label="Width of the page" aria-valuemin={NARROWEST} aria-valuemax={WIDEST} aria-valuenow={width} title="Drag to try any width"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, width, scale: shown / width }; }}
          onPointerMove={(e) => { const d = drag.current; if (d) onWidth(clampWidth(d.width + (e.clientX - d.x) / d.scale)); }}
          onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
          onKeyDown={(e) => { const by = e.key === 'ArrowLeft' ? -10 : e.key === 'ArrowRight' ? 10 : 0; if (by) { e.preventDefault(); onWidth(clampWidth(width + by * (e.shiftKey ? 10 : 1))); } }} />
        {two && <Device label="Phone" width={SITE_WIDTHS.phone} tall={tall} room={phoneRoom} html={html} onLink={go} />}
      </>}
      {site && site.pages.length === 0 && <p className="design-hint">There is nothing here yet. Each frame on this page of the design becomes a web page.</p>}
      {state.trial}
    </div>
  );
}

const Mark = ({ ok }: { ok: boolean | null }) => (
  <svg viewBox="0 0 20 20" aria-hidden="true" data-ok={ok ?? undefined}><path d={ok === null ? 'M6 10h.01M10 10h.01M14 10h.01' : ok ? 'M4.500 10.500l3.500 3.500 7.500-8' : 'M10 3.500l7 12.500H3zM10 8.500v3.500M10 14.200v.1'} /></svg>
);

export function SitePanel({ state, doc, urls, onWords, onAlt, onPick, onTry }: { state: SiteState; doc: DesignDoc; urls: Readonly<Record<string, string>>; onWords: (words: SiteWords) => void; /** What a picture shows, wherever it is used. */ onAlt: (src: string, alt: string) => void; /** Goes to a layer or frame in Draw. */ onPick: (id: string) => void; onTry: () => void }) {
  const { site, past, saved, busy } = state;
  const [writing, setWriting] = useState(false);
  const words = doc.site ?? {};
  // Each picture once, however many frames show it.
  const bare = useMemo(() => {
    const shown = new Set(site?.pages.flatMap((p) => [p.frame, p.phone ?? '']) ?? []);
    const out = new Map<string, { src: string; name: string }>();
    for (const f of doc.frames) if (shown.has(f.id)) for (const n of f.children) if (n.type === 'image' && n.src && !n.hidden && !n.alt) out.set(n.src, { src: n.src, name: n.name });
    return [...out.values()];
  }, [doc, site]);
  // The ones listed stay listed while they are being written, so the list does not jump under the hands.
  const [listed, setListed] = useState<{ src: string; name: string }[]>([]);
  const field = (label: string, key: 'name' | 'about', placeholder: string) => (
    <label className="design-text" data-row><span>{label}</span>
      <input key={`${key} ${words[key] ?? ''}`} defaultValue={words[key] ?? ''} placeholder={placeholder} maxLength={key === 'name' ? 120 : 300}
        onBlur={(e) => { const v = e.target.value.trim(); if (v !== (words[key] ?? '')) { const { [key]: _was, ...rest } = words; onWords(v ? { ...rest, [key]: v } : rest); } }}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
    </label>
  );
  const tiny = site?.pages.filter((p) => p.tiny.length) ?? [];
  return <>
    <section className="design-section" aria-label="Site">
      <div className="design-section-head"><div className="design-section-title">Site</div></div>
      {field('Name', 'name', site?.name ?? '')}
      {field('In search', 'about', 'One line about it')}
    </section>
    <section className="design-section" aria-label="Website pages">
      <div className="design-section-head"><div className="design-section-title">Pages</div></div>
      <ul className="design-site-pages">
        {site?.pages.map((p) => (
          <li key={p.file}><button type="button" aria-current={p.file === state.file || undefined} onClick={() => state.setFile(p.file)}>
            <span className="design-site-page"><strong>{p.name}</strong><small>{p.phone ? 'Has its own phone frame' : 'Fits a phone by itself'}</small></span>
            <span className="design-site-address">{p.file === 'index.html' ? 'First page' : p.file}</span>
          </button></li>
        ))}
      </ul>
    </section>
    <section className="design-section" aria-label="Before it goes out">
      <div className="design-section-head"><div className="design-section-title">Before it goes out</div></div>
      <ul className="design-site-checks">
        <li><Mark ok={past === null ? null : past.length === 0} /><span>{past === null ? 'Trying it at every width' : past.length === 0 ? `Everything fits from ${NARROWEST} to ${WIDEST} wide` : past.map((p) => `“${p.what}” on ${p.page} reaches past the edge at ${p.width} wide.`).join(' ')}</span></li>
        <li><Mark ok={!site || site.lost.length === 0} /><span>{!site || site.lost.length === 0 ? 'Every link goes somewhere' : site.lost.map((l) => `“${l.layer}” on ${l.page} goes to a frame that is not on this page of the design.`).join(' ')}</span></li>
        {tiny.map((p) => <li key={p.file}><Mark ok={false} /><span>Words on {p.name} are too small to read on a phone. Draw a frame called <button type="button" className="design-site-do" onClick={() => onPick(p.frame)}>{p.name}, phone</button> for it.</span></li>)}
        <li><Mark ok={bare.length === 0} /><span>{bare.length === 0 ? 'Every picture says what it shows' : <>{bare.length === 1 ? '1 picture has' : `${bare.length} pictures have`} no description, for people who can’t see {bare.length === 1 ? 'it' : 'them'}. {!writing && <button type="button" className="design-site-do" onClick={() => { setListed(bare); setWriting(true); }}>Write {bare.length === 1 ? 'it' : 'them'}</button>}</>}</span></li>
      </ul>
      {writing && (
        <ul className="design-site-alts" aria-label="Picture descriptions">
          {listed.map((b) => (
            <li key={b.src}><img src={urls[b.src]} alt="" />
              <input aria-label={`What ${b.name} shows`} placeholder="What it shows" maxLength={500} defaultValue="" onBlur={(e) => { const v = e.target.value.trim(); if (v) onAlt(b.src, v); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
            </li>
          ))}
        </ul>
      )}
    </section>
    <div className="design-site-out">
      <Button kind="primary" disabled={!site || site.pages.length === 0 || busy} onClick={() => void state.save()}>{busy ? 'Saving…' : 'Save website'}</Button>
      <Button disabled={!site || site.pages.length === 0 || busy} onClick={onTry}>Try it in Browser</Button>
      {saved && <Button onClick={() => void window.mobius.files?.show?.(saved.folder)}>Show the folder</Button>}
      <p className="design-hint">{saved ? `Saved in ${saved.folder}. ` : ''}A folder of ordinary web pages: put it with any web host. Mobius puts nothing online by itself.</p>
    </div>
  </>;
}

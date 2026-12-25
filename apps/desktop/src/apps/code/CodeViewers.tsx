import { useEffect, useMemo, useState } from 'react';
import { Marked } from 'marked';
import { isNotesFailure } from '@mobius/shared';

/** Files Code shows as a picture rather than as text. */
export const isPicture = (path: string): boolean => /\.(png|jpe?g|gif|webp|bmp|ico|svg)$/i.test(path);
/** Files Code can preview as a page (Ctrl+Shift+V). */
export const isMarkdown = (path: string): boolean => /\.(md|markdown|mdx)$/i.test(path);

const PAGE_STYLE = `
  :root { color-scheme: light dark; }
  body { margin: 0; padding: 24px 32px 48px; max-width: 760px; font: 15px/1.6 Inter, system-ui, sans-serif; color: CanvasText; background: Canvas; }
  h1, h2 { border-bottom: 1px solid color-mix(in srgb, CanvasText 15%, transparent); padding-bottom: .25em; }
  code, pre { font-family: "JetBrains Mono", ui-monospace, monospace; font-size: 13px; }
  pre { padding: 12px 14px; border-radius: 6px; overflow: auto; background: color-mix(in srgb, CanvasText 6%, transparent); }
  :not(pre) > code { padding: 1px 4px; border-radius: 4px; background: color-mix(in srgb, CanvasText 8%, transparent); }
  blockquote { margin: 0; padding-left: 14px; border-left: 3px solid color-mix(in srgb, CanvasText 25%, transparent); color: color-mix(in srgb, CanvasText 70%, transparent); }
  table { border-collapse: collapse; } th, td { border: 1px solid color-mix(in srgb, CanvasText 20%, transparent); padding: 4px 8px; }
  img { max-width: 100%; } a { color: LinkText; }
`;

/**
 * A Markdown file as it reads, beside nothing: the page is drawn in a frame that runs no scripts and loads nothing
 * from the network, so a file's HTML cannot reach Mobius. Images from the web or the project are not shown.
 */
export function MarkdownPreview({ text, name }: { text: string; name: string }) {
  const html = useMemo(() => new Marked({ gfm: true, async: false }).parse(text) as string, [text]);
  const doc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><style>${PAGE_STYLE}</style></head><body>${html}</body></html>`;
  return <iframe className="code-md-preview" title={`Preview of ${name}`} sandbox="" srcDoc={doc} />;
}

/** A picture in the project, shown at its size (or fitted), with its size in pixels and bytes. */
export function PictureView({ project, path }: { project: string; path: string }) {
  const [got, setGot] = useState<{ url: string; size: number } | { problem: string } | null>(null);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    let live = true;
    setGot(null);
    setDims(null);
    const api = window.mobius.code;
    if (!api?.readImage) { setGot({ problem: 'Pictures cannot be shown here.' }); return undefined; }
    void api.readImage(project, path).then((r) => {
      if (!live) return;
      setGot(isNotesFailure(r) ? { problem: r.message } : { url: `data:${r.mime};base64,${r.data}`, size: r.size });
    }).catch(() => { if (live) setGot({ problem: 'The picture could not be read.' }); });
    return () => { live = false; };
  }, [project, path]);
  if (!got) return null;
  if ('problem' in got) return <p className="note-empty">{got.problem}</p>;
  const kb = got.size < 1024 ? `${got.size} B` : got.size < 1024 * 1024 ? `${Math.round(got.size / 1024)} KB` : `${(got.size / 1024 / 1024).toFixed(1)} MB`;
  return (
    <figure className="code-picture">
      <div className="code-picture-stage"><img src={got.url} alt={path.split('/').pop() ?? path} onLoad={(e) => setDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} /></div>
      <figcaption className="muted">{dims ? `${dims.w} × ${dims.h} · ` : ''}{kb}</figcaption>
    </figure>
  );
}

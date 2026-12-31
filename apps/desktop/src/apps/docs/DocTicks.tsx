import { useDocOutline } from '../../common/pages/docs-outline';

/**
 * The document's headings at the page's left edge, where Docs has no side bar (docs/design/desk.md): a short line for
 * its title and for each, the one in view darker. Pointed at, or reached with Tab, they show their names; a press goes there. A window with
 * no room beside the page leaves them out, and the Outline panel under the document's name has the same.
 */
export function DocTicks({ title, atTop, onTop }: { /** The document's own title, the first line: in view until the first heading is passed. */ title: string | null; atTop: boolean; onTop: () => void }) {
  const outline = useDocOutline();
  if (!outline || outline.items.length < 2) return null;
  // At the top the title is what is being read, however much of a short document shows under it.
  const current = title !== null && atTop ? -1 : outline.current;
  return (
    <nav className="doc-ticks" aria-label="On this page">
      {title !== null && (
        <button type="button" data-level={1} aria-current={current < 0 ? 'location' : undefined} onClick={onTop}>
          <i aria-hidden="true" /><span>{title || 'Untitled'}</span>
        </button>
      )}
      {outline.items.map((h, i) => (
        <button key={`${i}:${h.text}`} type="button" data-level={Math.min(h.level, 3)} aria-current={i === current ? 'location' : undefined} onClick={() => outline.go(i)}>
          <i aria-hidden="true" /><span>{h.text || 'Untitled'}</span>
        </button>
      ))}
    </nav>
  );
}

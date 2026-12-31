import { useDocOutline } from '../../common/pages/docs-outline';

/**
 * The document's headings at the page's left edge, where Docs has no side bar (docs/design/desk.md): a short line for
 * each, the one in view darker. Pointed at, or reached with Tab, they show their names; a press goes there. A window with
 * no room beside the page leaves them out, and the Outline panel under the document's name has the same.
 */
export function DocTicks() {
  const outline = useDocOutline();
  if (!outline || outline.items.length < 2) return null;
  return (
    <nav className="doc-ticks" aria-label="On this page">
      {outline.items.map((h, i) => (
        <button key={`${i}:${h.text}`} type="button" data-level={Math.min(h.level, 3)} aria-current={i === outline.current ? 'location' : undefined} onClick={() => outline.go(i)}>
          <i aria-hidden="true" /><span>{h.text || 'Untitled'}</span>
        </button>
      ))}
    </nav>
  );
}

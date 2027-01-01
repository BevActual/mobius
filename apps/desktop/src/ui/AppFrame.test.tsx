import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppFrame, type ToolbarParts } from './AppFrame';

const bar = (parts: Partial<ToolbarParts>) => renderToStaticMarkup(<AppFrame toolbar={{ corner: { icon: null, places: [], draw: (page) => <div className="back">{page}</div> }, one: { more: [], name: [], panels: [] }, ...parts }}><main /></AppFrame>);

describe('AppFrame', () => {
  it('draws one row: the way back with the app icon, the name for screen readers and the title bar, then Undo and Redo, and Ask last', () => {
    const html = bar({ title: 'Quarterly review', folder: 'Work', one: { ask: <button>Ask</button>, more: [], name: [], panels: [] } });
    expect(html).toMatch(/<div class="back"><button[^>]*aria-label="File: Quarterly review"/);
    expect(html).toMatch(/<h1 class="strip-title"[^>]*title="Work › Quarterly review"[^>]*><span class="title-name">Quarterly review<\/span><\/h1>/);
    expect(html.indexOf('aria-label="Undo"')).toBeGreaterThan(html.indexOf('class="back"'));
    expect(html.indexOf('>Ask<')).toBeGreaterThan(html.indexOf('aria-label="Redo"'));
    expect(html).not.toMatch(/role="tab"/);
  });

  it('has no Undo and Redo where the app has a history of its own', () => {
    expect(bar({ title: 'northfield.com', history: false })).not.toContain('aria-label="Undo"');
  });

  it('shows the Mobius status line only when given', () => {
    expect(bar({ title: 'Inbox' })).not.toContain('mobius-working');
    expect(bar({ title: 'Inbox', working: <button className="mobius-working">Mobius · drafting in Mail</button> })).toContain('Mobius · drafting in Mail');
  });
});

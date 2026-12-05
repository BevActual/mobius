import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppFrame } from './AppFrame';

describe('AppFrame', () => {
  it('marks the toolbar slot covered while something covers the app, such as Settings, so only its own controls show', () => {
    const shown = renderToStaticMarkup(<AppFrame toolbar={{ title: 'Inbox' }}><main /></AppFrame>);
    const covered = renderToStaticMarkup(<AppFrame toolbar={{ title: 'Settings', appControls: false }}><main /></AppFrame>);
    expect(shown).toMatch(/<div class="ui-toolbar-slot"><\/div>/);
    expect(covered).toMatch(/<div class="ui-toolbar-slot" data-covered="true"><\/div>/);
  });

  it('draws the title row with the app icon, File, the tabs (Home, then View) and what is open in the middle', () => {
    const html = renderToStaticMarkup(<AppFrame toolbar={{ title: 'Quarterly review', folder: 'Work', lead: <button>Go</button>, file: <span data-file>File</span> }}><main /></AppFrame>);
    expect(html).toMatch(/<div class="bar-tabs" role="tablist" aria-label="Toolbar">/);
    const tabs = [...html.matchAll(/role="tab"[^>]*aria-selected="(true|false)"[^>]*data-tab="(\w+)"/g)].map((m) => [m[2], m[1]]);
    expect(tabs).toEqual([['home', 'true'], ['view', 'false']]);
    // File comes after the app icon and before the tabs.
    expect(html.indexOf('data-file')).toBeGreaterThan(html.indexOf('>Go<'));
    expect(html.indexOf('data-file')).toBeLessThan(html.indexOf('role="tablist"'));
    // The folder is beside the heading, which is the name alone.
    expect(html).toMatch(/<span class="title-folder">Work<span class="title-sep" aria-hidden="true">›<\/span><\/span><h1 class="strip-title"[^>]*><span class="title-name">Quarterly review<\/span><\/h1>/);
  });

  it('shows the Mobius status line only when given, and the end group in the tool row', () => {
    const idle = renderToStaticMarkup(<AppFrame toolbar={{ title: 'Inbox', trail: <button>Mobius</button> }}><main /></AppFrame>);
    const busy = renderToStaticMarkup(<AppFrame toolbar={{ title: 'Inbox', working: <button className="mobius-working">Mobius · drafting in Mail</button> }}><main /></AppFrame>);
    expect(idle).not.toContain('mobius-working');
    expect(busy).toContain('Mobius · drafting in Mail');
    expect(idle).toMatch(/<header class="context-strip" data-titled="true">.*<div class="strip-right" role="group" aria-label="Applications">.*<button>Mobius<\/button>/);
  });
});

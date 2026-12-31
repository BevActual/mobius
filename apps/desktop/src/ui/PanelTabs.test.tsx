import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { besideShows, InspectorDock, PanelTab, PanelTabsProvider, frontTab, inspectorStartsOpen, mobiusSteppedAside, useShowPanelTab } from './PanelTabs';

const tab = (id: string, shown = false) => ({ id, name: id, shown });

describe('the inspector', () => {
  it('takes no room while the app has no panels of its own', () => {
    // Kept, hidden, so visiting such an app doesn't draw it again (and leave the old one held).
    expect(renderToStaticMarkup(<PanelTabsProvider><InspectorDock /></PanelTabsProvider>)).toMatch(/^<aside class="dock inspector" aria-label="Inspector" hidden=""/);
    expect(renderToStaticMarkup(<InspectorDock />)).toBe('');
  });
  it('draws nothing for a panel outside the frame, or before the inspector gives it a place', () => {
    expect(renderToStaticMarkup(<PanelTab id="adjust" name="Adjust"><p>Exposure</p></PanelTab>)).toBe('');
    expect(renderToStaticMarkup(<PanelTabsProvider><PanelTab id="adjust" name="Adjust"><p>Exposure</p></PanelTab></PanelTabsProvider>)).toBe('');
  });
  it('starts open when one of its panels starts shown, and then as the person left it', () => {
    expect(inspectorStartsOpen([tab('outline')], null)).toBe(false);
    expect(inspectorStartsOpen([tab('outline'), tab('format', true)], null)).toBe(true);
    expect(inspectorStartsOpen([tab('format', true)], 'closed')).toBe(false);
    expect(inspectorStartsOpen([tab('outline')], 'open')).toBe(true);
  });
  it('opens on the panel chosen last while it is still there, else the first', () => {
    expect(frontTab([], 'x')).toBeNull();
    expect(frontTab([tab('a'), tab('b')], 'b')).toBe('b');
    expect(frontTab([tab('a'), tab('b')], 'gone')).toBe('a');
  });
  it('sends a request for Mobius to the Mobius panel, never to a tab', () => {
    let opened = 0;
    let show: ((id: string) => void) | null = null;
    function Probe() { show = useShowPanelTab(); return null; }
    renderToStaticMarkup(<Probe />);
    expect(() => show!('adjust')).not.toThrow();
    renderToStaticMarkup(<PanelTabsProvider open={() => { opened += 1; }}><Probe /></PanelTabsProvider>);
    show!('adjust');
    expect(opened).toBe(0);
    show!('mobius');
    expect(opened).toBe(1);
  });
  it('steps Mobius aside only where the window has room for one and the open inspector is in front', () => {
    expect(mobiusSteppedAside(true, true, 'inspector')).toBe(true);
    expect(mobiusSteppedAside(false, true, 'inspector')).toBe(false);
    expect(mobiusSteppedAside(true, false, 'inspector')).toBe(false);
    expect(mobiusSteppedAside(true, true, 'mobius')).toBe(false);
  });
});

describe('settings that stand beside what is chosen', () => {
  it('come with the choice, stay away from the one they were put away for, and stay when kept or asked for', () => {
    expect(besideShows(false, false, null, null)).toBe(false);
    expect(besideShows(false, false, 'Sofa', null)).toBe(true);
    expect(besideShows(false, false, 'Sofa', 'Sofa')).toBe(false);
    expect(besideShows(false, false, 'Wall', 'Sofa')).toBe(true);
    expect(besideShows(true, false, null, null)).toBe(true);
    expect(besideShows(false, true, null, null)).toBe(true);
  });
});

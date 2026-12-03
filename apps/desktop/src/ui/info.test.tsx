import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Knob } from './Instrument';
import { ParamCell, aboutSetting } from './Slider';
import { InfoCorner } from './InfoCorner';

describe('help and moved settings', () => {
  it('a knob something moves draws a ring and says what moves it', () => {
    const html = renderToStaticMarkup(<Knob label="Mix" value={0.5} min={0} max={1} help="How much you hear." moved="automation" onChange={() => {}} />);
    expect(html).toContain('data-moved="automation"');
    expect(html).toContain('data-help="How much you hear."');
    expect(html).toContain('ui-knob-ring');
    expect(html).toMatch(/aria-describedby="[^"]+-about"/);
    expect(html).toContain('Automated: its line moves it as the song plays. How much you hear.');
  });
  it('a knob nothing moves has no ring and no description', () => {
    const html = renderToStaticMarkup(<Knob label="Mix" value={0.5} min={0} max={1} onChange={() => {}} />);
    expect(html).not.toContain('ui-knob-ring');
    expect(html).not.toContain('aria-describedby');
  });
  it('a cell something moves shows a dot after its name', () => {
    const html = renderToStaticMarkup(<ParamCell label="Volume" value={0.8} min={0} max={1} moved="modulator" onChange={() => {}} />);
    expect(html).toContain('data-moved="modulator"');
    expect(html).toContain('ui-moved-dot');
    expect(aboutSetting('macro')).toBe('A macro moves it');
  });
  it('the info corner shows its idle words until something is pointed at', () => {
    const html = renderToStaticMarkup(<InfoCorner scope={{ current: null }} idle="Point at a setting." />);
    expect(html).toContain('data-idle="true"');
    expect(html).toContain('Point at a setting.');
    expect(html).toContain('aria-hidden="true"');
  });
});

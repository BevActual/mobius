import { describe, expect, it } from 'vitest';
import { defaultSetup, pageRule, paperFor, readSetup, textWidth } from './doc-page-setup';

describe('page setup', () => {
  it('starts on Letter where it is the custom and A4 elsewhere', () => {
    expect(paperFor('en-US')).toBe('letter');
    expect(paperFor('en-CA')).toBe('letter');
    expect(paperFor('en-GB')).toBe('a4');
    expect(paperFor('en-AU')).toBe('a4');
    expect(paperFor('de-DE')).toBe('a4');
    expect(defaultSetup('fr-FR')).toEqual({ paper: 'a4', orientation: 'portrait', margins: 'normal' });
  });

  it('makes the text as wide as the paper less its margins', () => {
    expect(textWidth({ paper: 'letter', orientation: 'portrait', margins: 'normal' })).toBe(624);
    expect(textWidth({ paper: 'letter', orientation: 'portrait', margins: 'narrow' })).toBe(720);
    expect(textWidth({ paper: 'letter', orientation: 'landscape', margins: 'normal' })).toBe(864);
    expect(textWidth({ paper: 'a4', orientation: 'portrait', margins: 'wide' })).toBe(410);
  });

  it('prints on the same paper and margins', () => {
    expect(pageRule({ paper: 'a4', orientation: 'landscape', margins: 'narrow' })).toBe('@page { size: A4 landscape; margin: 0.5in 0.5in; }');
    expect(pageRule({ paper: 'letter', orientation: 'portrait', margins: 'wide' })).toBe('@page { size: letter portrait; margin: 1in 2in; }');
  });

  it('reads back what was kept, and the default for anything else', () => {
    const fallback = defaultSetup('en-US');
    expect(readSetup('{"paper":"a4","orientation":"landscape","margins":"wide"}', fallback)).toEqual({ paper: 'a4', orientation: 'landscape', margins: 'wide' });
    expect(readSetup('{"paper":"legal","margins":"huge"}', fallback)).toEqual(fallback);
    expect(readSetup('not json', fallback)).toEqual(fallback);
    expect(readSetup(null, fallback)).toEqual(fallback);
  });

  it('puts the page number and the title in the margin when printed, and none on a title page', () => {
    const base = { paper: 'letter', orientation: 'portrait', margins: 'normal' } as const;
    expect(pageRule({ ...base, numbers: 'bottom' })).toBe('@page { size: letter portrait; margin: 1in 1in; @bottom-center { content: counter(page); font-family: system-ui, sans-serif; font-size: 9pt; color: #6b6b6b; } }');
    const both = pageRule({ ...base, numbers: 'corner', title: true, skipFirst: true }, 'Say "hi" \\ go');
    expect(both).toContain('@bottom-right { content: counter(page);');
    expect(both).toContain('@top-center { content: "Say \\"hi\\" \\\\ go";');
    expect(both).toContain('@page :first { @bottom-right { content: none; } @top-center { content: none; } }');
    expect(pageRule({ ...base, title: true }, '')).toBe('@page { size: letter portrait; margin: 1in 1in; }');
    expect(readSetup('{"paper":"a4","numbers":"corner","title":true,"skipFirst":true}')).toEqual({ paper: 'a4', orientation: 'portrait', margins: 'normal', numbers: 'corner', title: true, skipFirst: true });
    expect(readSetup('{"paper":"a4","numbers":"everywhere","title":"yes"}')).toEqual({ paper: 'a4', orientation: 'portrait', margins: 'normal' });
  });
});

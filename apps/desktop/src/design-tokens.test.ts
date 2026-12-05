import { describe, expect, it } from 'vitest';
import { parseDesign, type DesignDoc } from './design-format';
import { layerCss } from './design-react';
import { tokensCss, tokensJson } from './design-tokens';

const read = (o: unknown): DesignDoc => { const r = parseDesign(JSON.stringify(o)); if ('error' in r) throw new Error(r.error); return r.doc; };
const FILE = {
  version: 1, modes: ['Light', 'Dark'],
  styles: [{ name: 'Ink', color: '#1d1d1f', modes: { Dark: '#f5f5f7' } }, { name: 'Brand Blue', color: '#0a84ff' }],
  textStyles: [{ name: 'Title', font: 'Inter', size: 32, weight: 700, lineHeight: 1.2, letter: -0.5 }],
  frames: [{ id: 'f', name: 'Home', w: 390, h: 844, children: [
    { id: 'card', type: 'rect', name: 'Card', x: 24, y: 160, w: 342, h: 180, fill: 'style:Brand Blue', radius: 20, opacity: 0.9 },
    { id: 'title', type: 'text', name: 'Title', x: 24, y: 96, w: 342, h: 40, text: 'Hi', textStyle: 'Title', color: 'style:Ink' },
  ] }],
};

describe('inspect and tokens', () => {
  it('gives a layer’s CSS, with the styles it uses noted', () => {
    const d = read(FILE);
    expect(layerCss(d, d.frames[0]!, 'card')).toBe([
      '/* --brand-blue: #0a84ff */',
      'position: absolute;', 'left: 24px;', 'top: 160px;', 'width: 342px;', 'height: 180px;',
      'background: var(--brand-blue);', 'border-radius: 20px;', 'opacity: 0.9;',
    ].join('\n'));
    const title = layerCss(d, d.frames[0]!, 'title')!;
    expect(title).toContain('font-size: 32px;');
    expect(title).toContain('font-weight: 700;');
    expect(title).toContain('line-height: 1.2;');
    expect(title).toContain('letter-spacing: -0.5px;');
    expect(layerCss(d, d.frames[0]!, 'nope')).toBeNull();
  });

  it('writes the styles as CSS custom properties, a block per other mode, and a class per text style', () => {
    expect(tokensCss(read(FILE))).toBe([
      '/* Colour and text styles, from Design. */', '',
      ':root {', '  --ink: #1d1d1f;', '  --brand-blue: #0a84ff;', '}', '',
      '[data-mode="Dark"] {', '  --ink: #f5f5f7;', '}', '',
      '.text-title {', '  font-family: "Inter", sans-serif;', '  font-size: 32px;', '  font-weight: 700;', '  line-height: 1.2;', '  letter-spacing: -0.5px;', '}', '',
    ].join('\n'));
  });

  it('writes design tokens JSON with each mode’s colour', () => {
    const json = JSON.parse(tokensJson(read(FILE))) as Record<string, Record<string, Record<string, unknown>>>;
    expect(json.color!.Ink).toEqual({ $type: 'color', $value: '#1d1d1f', $extensions: { 'app.mobius.modes': { Light: '#1d1d1f', Dark: '#f5f5f7' } } });
    expect(json.typography!.Title!.$value).toEqual({ fontFamily: 'Inter', fontSize: '32px', fontWeight: 700, lineHeight: 1.2, letterSpacing: '-0.5px' });
  });
});

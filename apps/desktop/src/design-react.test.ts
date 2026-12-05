import { createElement, type ComponentType } from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { parseDesign, type DesignDoc } from './design-format';
import { componentName, frameReact, varName } from './design-react';

const read = (o: unknown): DesignDoc => { const r = parseDesign(JSON.stringify(o)); if ('error' in r) throw new Error(r.error); return r.doc; };

/** The generated file compiled as a project would, with its errors, and its component drawn to HTML. */
function compile(text: string): { errors: string[]; html: string } {
  const out = ts.transpileModule(text, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }, reportDiagnostics: true, fileName: 'Screen.tsx' });
  const errors = (out.diagnostics ?? []).map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
  const mod: { exports: { default?: ComponentType } } = { exports: {} };
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  new Function('require', 'module', 'exports', out.outputText)((id: string) => (id === 'react/jsx-runtime' ? jsxRuntime : {}), mod, mod.exports);
  return { errors, html: renderToStaticMarkup(createElement(mod.exports.default!)) };
}

const FILE = {
  version: 1,
  styles: [{ name: 'Ink', color: '#1d1d1f', modes: { Dark: '#f5f5f7' } }, { name: 'Brand Blue', color: '#0a84ff' }],
  modes: ['Light', 'Dark'],
  frames: [
    { id: 'f1', name: 'Home — trip', w: 390, h: 844, fill: '#ffffff', radius: 30, groups: [{ id: 'g1', name: 'Ring', op: 'exclude' }], children: [
      { id: 'n1', type: 'text', name: 'Title', x: 24, y: 96, w: 342, h: 40, text: 'Lisbon "offsite" {soon}', size: 32, weight: 700, color: 'style:Ink' },
      { id: 'n2', type: 'rect', name: 'Card', x: 24, y: 160, w: 342, h: 180, fill: 'style:Brand Blue', radius: 20, shadow: { x: 0, y: 4, blur: 12, spread: 0, color: '#00000033' } },
      { id: 'n3', type: 'ellipse', name: 'Outer', x: 24, y: 400, w: 80, h: 80, fill: '#ff9f0a', group: 'g1' },
      { id: 'n4', type: 'ellipse', name: 'Hole', x: 44, y: 420, w: 40, h: 40, fill: '#ff9f0a', group: 'g1' },
      { id: 'n5', type: 'instance', name: 'Button', of: 'f2', x: 24, y: 700, w: 160, h: 48 },
      { id: 'n6', type: 'instance', name: 'Button', of: 'f2', x: 200, y: 700, w: 160, h: 48, overrides: { 'f2-l': { text: 'Cancel' } } },
      { id: 'n7', type: 'image', name: 'Beach', src: 'Home%20files/beach%201.png', x: 0, y: 0, w: 390, h: 90, fit: 'contain' },
      { id: 'n8', type: 'path', name: 'Tick', x: 300, y: 400, w: 20, h: 10, points: [[0, 0], [0.5, 1], [1, 0]], stroke: '#000000', strokeWidth: 2 },
    ] },
    { id: 'f2', name: 'Primary button', w: 160, h: 48, fill: 'style:Brand Blue', radius: 12, component: true, children: [
      { id: 'f2-l', type: 'text', name: 'Label', x: 0, y: 12, w: 160, h: 24, text: 'Book', size: 16, weight: 600, color: '#ffffff', align: 'center' },
    ] },
    { id: 'f3', name: 'List', w: 300, h: 10, fill: 'transparent', layout: { dir: 'column', gap: 8, pad: 16, align: 'start', hug: true }, children: [
      { id: 'a', type: 'rect', name: 'Row', x: 16, y: 16, w: 268, h: 40 },
      { id: 'b', type: 'rect', name: 'Row', x: 16, y: 64, w: 268, h: 40 },
    ] },
  ],
};

describe('a frame as React code', () => {
  it('names components and colour variables from what the design calls them', () => {
    expect(componentName('Home — trip')).toBe('HomeTrip');
    expect(componentName('2 column')).toBe('Screen2Column');
    expect(varName('Brand Blue')).toBe('--brand-blue');
  });

  it('writes a component that compiles and draws the frame’s layers where they are', () => {
    const d = read(FILE);
    const out = frameReact(d, d.frames[0]!);
    expect(out.file).toBe('HomeTrip.tsx');
    const { errors, html } = compile(out.text);
    expect(errors).toEqual([]);
    // Colour styles are custom properties on the outer box, and layers use them.
    expect(out.text).toContain("'--ink': '#1d1d1f'");
    expect(out.text).toContain("background: 'var(--brand-blue)'");
    expect(html).toContain('--brand-blue:#0a84ff');
    expect(html).toContain('Lisbon &quot;offsite&quot; {soon}');
    expect(html).toContain('position:absolute;left:24px;top:160px;width:342px;height:180px');
    expect(html).toContain('box-shadow:0px 4px 12px 0px #00000033');
    // The ring is one SVG path with its hole.
    expect(html).toMatch(/<svg aria-label="Ring"[^>]*><path d="M[^"]+M[^"]+" fill-rule="evenodd" fill="#ff9f0a">/);
    expect(html).toContain('src="beach 1.png"');
    expect(html).toContain('object-fit:contain');
    expect(html).toMatch(/<svg aria-label="Tick"[^>]*><path d="[^"]+" fill="none" stroke="#000000" stroke-width="2"/);
    // The plain copy uses the button component; the one with its own text draws it in place.
    expect(out.text).toContain('function PrimaryButton() {');
    expect(out.text).toContain('<PrimaryButton />');
    expect(html.match(/>Book</g)).toHaveLength(1);
    expect(html).toContain('>Cancel<');
  });

  it('shows a frame in its mode, and lays out an auto layout frame with flexbox', () => {
    const d = read(FILE);
    const dark = frameReact(d, { ...d.frames[0]!, mode: 'Dark' });
    expect(dark.text).toContain("'--ink': '#f5f5f7'");
    const list = frameReact(d, d.frames[2]!);
    const { errors, html } = compile(list.text);
    expect(errors).toEqual([]);
    expect(html).toContain('display:flex;flex-direction:column;gap:8px;padding:16px;align-items:flex-start');
    expect(html).not.toContain('position:absolute');
    expect(html.match(/width:268px;height:40px/g)).toHaveLength(2);
  });
});

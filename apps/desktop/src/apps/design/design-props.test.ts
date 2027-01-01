import { describe, expect, it } from 'vitest';
import { bindProp, detach, parseDesign, propsOf, renameProp, withOverride, writeDesign, type DesignDoc } from './design-format';
import { frameSvg } from './design-svg';

const read = (o: unknown): DesignDoc => { const r = parseDesign(JSON.stringify(o)); if ('error' in r) throw new Error(r.error); return r.doc; };
const FILE = {
  version: 1, styles: [],
  frames: [
    { id: 'btn', name: 'Button', w: 160, h: 48, component: true, children: [
      { id: 'icon', type: 'instance', name: 'Icon', of: 'star', x: 8, y: 12, w: 24, h: 24, bind: { show: 'Has icon', swap: 'Icon' } },
      { id: 'label', type: 'text', name: 'Label', x: 40, y: 12, w: 112, h: 24, text: 'Book', bind: { text: 'Label', swap: 'nope' } },
    ] },
    { id: 'star', name: 'Star', w: 24, h: 24, component: true, fill: '#ffcc00', children: [{ id: 's', type: 'ellipse', name: 'Dot', x: 0, y: 0, w: 24, h: 24, fill: '#ffcc00' }] },
    { id: 'heart', name: 'Heart', w: 24, h: 24, component: true, children: [{ id: 'h', type: 'rect', name: 'Box', x: 0, y: 0, w: 24, h: 24, fill: '#ff2d55' }] },
    { id: 'home', name: 'Home', w: 390, h: 844, children: [
      { id: 'c1', type: 'instance', name: 'Button', of: 'btn', x: 20, y: 20, w: 160, h: 48 },
      { id: 'c2', type: 'instance', name: 'Button', of: 'btn', x: 20, y: 80, w: 160, h: 48, props: { Label: 'Cancel', 'Has icon': false, Icon: 'heart', junk: 3 } },
    ] },
  ],
};

describe('component properties', () => {
  it('read bindings and a copy’s values, and keep them on save', () => {
    const d = read(FILE);
    const btn = d.frames[0]!;
    expect(btn.children[0]!.bind).toEqual({ show: 'Has icon', swap: 'Icon' });
    // A text layer can't be swapped.
    expect(btn.children[1]!.bind).toEqual({ text: 'Label' });
    expect(d.frames[3]!.children[1]!.props).toEqual({ Label: 'Cancel', 'Has icon': false, Icon: 'heart' });
    expect(read(JSON.parse(writeDesign(d)))).toEqual(d);
  });

  it('list a component’s properties with the values it has itself', () => {
    const d = read(FILE);
    expect(propsOf(d.frames[0]!)).toEqual([
      { name: 'Has icon', kind: 'show', value: true, layers: ['icon'] },
      { name: 'Icon', kind: 'swap', value: 'star', layers: ['icon'] },
      { name: 'Label', kind: 'text', value: 'Book', layers: ['label'] },
    ]);
  });

  it('show each copy as its values say', () => {
    const d = read(FILE);
    const [icon, label] = d.frames[0]!.children;
    const [plain, set] = d.frames[3]!.children;
    expect(withOverride(label!, plain!).text).toBe('Book');
    expect(withOverride(label!, set!).text).toBe('Cancel');
    expect(withOverride(icon!, set!)).toMatchObject({ hidden: true, of: 'heart' });
    // A direct edit on the copy still wins.
    expect(withOverride(label!, { ...set!, overrides: { label: { text: 'Later' } } }).text).toBe('Later');
    const svg = frameSvg(d, d.frames[3]!, {}, (t) => t.length * 8);
    expect(svg).toContain('>Cancel</tspan>');
    expect(svg.match(/#ffcc00/g)?.length).toBeGreaterThan(0);
  });

  it('rename a property on the component and its copies, and forget it when nothing is bound', () => {
    const d = read(FILE);
    renameProp(d, 'btn', 'Label', 'Text');
    expect(d.frames[0]!.children[1]!.bind).toEqual({ text: 'Text' });
    expect(d.frames[3]!.children[1]!.props).toEqual({ Text: 'Cancel', 'Has icon': false, Icon: 'heart' });
    bindProp(d, 'btn', 'label', 'text', null);
    expect(d.frames[0]!.children[1]!.bind).toBeUndefined();
    expect(d.frames[3]!.children[1]!.props).toEqual({ 'Has icon': false, Icon: 'heart' });
    // A name taken by another kind gets one of its own.
    expect(bindProp(d, 'btn', 'label', 'show', 'Icon')).toBe('Icon 2');
  });

  it('detach a copy into layers as its values show them', () => {
    const d = read(FILE);
    const ids = detach(d, 'c2');
    const layers = d.frames[3]!.children.filter((c) => ids.includes(c.id));
    expect(layers.map((l) => [l.type, l.text])).toEqual([['text', 'Cancel']]);
  });
});

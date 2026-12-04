import { describe, expect, it } from 'vitest';
import { changedIds, gradientCss, gradientLine, fontStack, setType, typeOf, componentOf, contrast, copyOf, coverCrop, detach, freshId, groupLayers, layoutFrame, lineEnds, orderByPlace, ungroup, withGroup, lineFrom, makeComponent, moveLayer, nextFramePlace, withOverride, parseDesign, resolveColor, writeDesign, type DesignDoc } from './design-format';

const FILE = JSON.stringify({
  version: 1,
  styles: [{ name: 'Primary', color: '#5856d6' }],
  frames: [
    { id: 'f1', name: 'Home', x: 0, y: 0, w: 393, h: 852, fill: '#ffffff', children: [
      { id: 'n1', type: 'text', name: 'Title', x: 24, y: 80, w: 345, h: 40, text: 'Lisbon offsite', size: 28, weight: 700, color: 'style:Primary' },
      { id: 'n2', type: 'rect', x: 24, y: 140, w: 345, h: 120, fill: '#f2f2f7', radius: 16 },
    ] },
    { name: 'Empty' },
  ],
});
const doc = (text: string): DesignDoc => { const r = parseDesign(text); if ('error' in r) throw new Error(r.error); return r.doc; };

describe('designs', () => {
  it('read frames, layers and styles, with defaults for what a file leaves out', () => {
    const d = doc(FILE);
    expect(d.frames).toHaveLength(2);
    expect(d.frames[0]!.children[1]).toMatchObject({ id: 'n2', type: 'rect', name: 'Rectangle', radius: 16, opacity: 1 });
    expect(d.frames[1]).toMatchObject({ id: 'f2', name: 'Empty', x: 460, w: 393, fill: '#ffffff', children: [] });
    expect(resolveColor('style:Primary', d.styles)).toBe('#5856d6');
    expect(resolveColor('#123', d.styles)).toBe('#123');
    expect(parseDesign('{ nope')).toHaveProperty('error');
    expect(doc('{"frames":[{"fill":"red; background:url(x)"}]}').frames[0]!.fill).toBe('#ffffff');
  });

  it('write back what they read, one layer to a line', () => {
    const d = doc(FILE);
    const text = writeDesign(d);
    expect(doc(text)).toEqual(d);
    expect(text).toContain('\n      {"id":"n2","type":"rect","name":"Rectangle","x":24,"y":140,"w":345,"h":120,"fill":"#f2f2f7","radius":16}\n');
    expect(doc(writeDesign({ version: 1, styles: [], frames: [] }))).toEqual({ version: 1, styles: [], frames: [] });
  });

  it('keep a layer hidden or locked, and leave the flags out when they are off', () => {
    const d = doc(FILE);
    d.frames[0]!.children[1]!.hidden = true;
    d.frames[0]!.children[0]!.locked = true;
    const text = writeDesign(d);
    expect(text).toContain('"radius":16,"hidden":true}');
    expect(text).toContain('"locked":true}');
    expect(doc(text).frames[0]!.children.map((c) => [c.hidden, c.locked])).toEqual([[undefined, true], [true, undefined]]);
    expect(doc('{"frames":[{"children":[{"hidden":"yes","locked":1}]}]}').frames[0]!.children[0]).not.toHaveProperty('hidden');
    expect(writeDesign(doc(FILE))).not.toContain('hidden');
  });

  it('find what a turn changed, and new ids and places', () => {
    const before = doc(FILE);
    const after = doc(FILE);
    after.frames[0]!.children[0]!.color = '#ffffff';
    after.frames.push({ ...after.frames[0]!, id: 'f3', name: 'Home — Dark', children: [] });
    expect([...changedIds(before, after)]).toEqual(['n1', 'f3']);
    expect(freshId(before, 'n')).toBe('n5');
    expect(nextFramePlace(before)).toEqual({ x: 933, y: 0 });
    expect(contrast('#ffffff', '#000000')).toBe(21);
    expect(contrast('#777777', '#ffffff')).toBeLessThan(4.5);
  });

  it('keep a border only when it has a colour and a width', () => {
    const d = doc(FILE);
    expect(d.frames[0]).toMatchObject({ stroke: 'transparent', strokeWidth: 0 });
    d.frames[0]!.children[1]!.stroke = '#ff0000';
    d.frames[0]!.children[1]!.strokeWidth = 2;
    d.frames[1]!.stroke = 'style:Primary';
    d.frames[1]!.strokeWidth = 1;
    const text = writeDesign(d);
    expect(text).toContain('"radius":16,"stroke":"#ff0000","strokeWidth":2}');
    expect(doc(text)).toEqual(d);
    d.frames[0]!.children[1]!.strokeWidth = 0;
    expect(writeDesign(d)).not.toContain('#ff0000');
  });

  it('move a layer in the list, in front of or behind another, or onto another frame where it keeps its place', () => {
    const d = doc(FILE);
    expect(moveLayer(d, 'n1', 'n2', 'above')).toBe(true);
    expect(d.frames[0]!.children.map((c) => c.id)).toEqual(['n2', 'n1']);
    moveLayer(d, 'n1', 'n2', 'below');
    expect(d.frames[0]!.children.map((c) => c.id)).toEqual(['n1', 'n2']);
    expect(moveLayer(d, 'n1', 'f2', 'above')).toBe(true);
    expect(d.frames[1]!.children[0]).toMatchObject({ id: 'n1', x: 24 - 460, y: 80 });
    expect(moveLayer(d, 'n2', 'n2', 'above')).toBe(false);
    expect(moveLayer(d, 'f1', 'n2', 'above')).toBe(false);
  });

  it('make a component from layers, leave a copy in their place, and keep copies with their own text', () => {
    const d = doc(FILE);
    const made = makeComponent(d, 'f1', ['n1', 'n2'], 'Card')!;
    const main = d.frames.find((f) => f.id === made.component)!;
    expect(main).toMatchObject({ name: 'Card', component: true, x: 933, w: 345, h: 180 });
    expect(main.children.map((c) => [c.id, c.x, c.y])).toEqual([['n1', 0, 0], ['n2', 0, 60]]);
    const copy = d.frames[0]!.children.find((c) => c.id === made.copy)!;
    expect(copy).toMatchObject({ type: 'instance', of: made.component, x: 24, y: 80, w: 345, h: 180 });
    expect(d.frames[0]!.children.map((c) => c.id)).toEqual([made.copy]);
    expect(componentOf(d, copy)).toBe(main);
    copy.overrides = { n1: { text: 'Porto' } };
    expect(withOverride(main.children[0]!, copy).text).toBe('Porto');
    // Written and read back as it was.
    expect(doc(writeDesign(d))).toEqual(d);
    // A second copy; then the first, twice as wide, made back into plain layers with its own text.
    d.frames[0]!.children.push(copyOf(d, main, 24, 400));
    copy.w = 690;
    const ids = detach(d, copy.id);
    expect(ids).toHaveLength(2);
    expect(d.frames[0]!.children.map((c) => c.type)).toEqual(['text', 'rect', 'instance']);
    expect(d.frames[0]!.children[0]).toMatchObject({ text: 'Porto', x: 24, w: 690 });
    expect(new Set(d.frames[0]!.children.map((c) => c.id)).size).toBe(3);
    expect(makeComponent(d, 'f1', ['nope'], 'X')).toBeNull();
    expect(doc('{"frames":[{"children":[{"type":"instance"}]}]}').frames[0]!.children[0]!.type).toBe('rect');
  });

  it('keeps images and lines, with only what differs written back', () => {
    const d = doc('{"frames":[{"id":"f1","children":[{"id":"i","type":"image","src":"Home%20files/hero.png","radius":12},{"id":"l","type":"line","w":120,"h":0,"flip":true,"dash":true,"ends":"end"},{"id":"x","type":"image"}]}]}');
    const [img, line, bad] = d.frames[0]!.children;
    expect(img).toMatchObject({ type: 'image', src: 'Home%20files/hero.png', radius: 12, fill: 'transparent', name: 'Image' });
    expect(line).toMatchObject({ type: 'line', w: 120, h: 0, flip: true, dash: true, ends: 'end', stroke: '#1d1d1f', strokeWidth: 2 });
    expect(bad!.type).toBe('rect');
    const again = doc(writeDesign(d));
    expect(again.frames[0]!.children.slice(0, 2)).toEqual([img, line]);
    expect(writeDesign(d)).not.toMatch(/"src":"Home%20files\/hero.png","fill"/);
  });

  it('draws a line from point to point, Shift keeping it to 45°', () => {
    expect(lineFrom(10, 10, 110, 60)).toEqual({ x: 10, y: 10, w: 100, h: 50 });
    expect(lineFrom(110, 10, 10, 60)).toEqual({ x: 10, y: 10, w: 100, h: 50, flip: true });
    expect(lineFrom(0, 0, 100, 20, true)).toEqual({ x: 0, y: 0, w: 100, h: 0 });
    expect(lineFrom(0, 0, 10, -100, true)).toEqual({ x: 0, y: -100, w: 0, h: 100 });
    expect(lineFrom(0, 0, 100, -80, true)).toEqual({ x: 0, y: -100, w: 100, h: 100, flip: true });
    expect(lineEnds({ w: 100, h: 50, flip: true })).toEqual({ x1: 0, y1: 50, x2: 100, y2: 0 });
  });

  it('crops a picture to fill its box', () => {
    expect(coverCrop({ w: 400, h: 200 }, { w: 100, h: 100 })).toEqual({ sx: 100, sy: 0, sw: 200, sh: 200 });
    expect(coverCrop({ w: 100, h: 300 }, { w: 100, h: 100 })).toEqual({ sx: 0, sy: 100, sw: 100, sh: 100 });
  });
});

describe('groups and auto layout', () => {
  const rect = (id: string, x: number, y: number, w: number, h: number, extra = {}) => ({ id, type: 'rect', name: id, x, y, w, h, ...extra });
  const read = (frame: object) => { const r = parseDesign(JSON.stringify({ version: 1, frames: [frame] })); if (!('doc' in r)) throw new Error(r.error); return r.doc; };

  it('places layers in a row, gap apart and pad in, lined up across; a group moves as one', () => {
    const doc = read({ id: 'f1', x: 0, y: 0, w: 400, h: 100, layout: { dir: 'row', gap: 10, pad: 20, align: 'center' }, groups: [{ id: 'g1', name: 'Pair' }], children: [
      rect('a', 300, 300, 40, 20),
      rect('b', 0, 0, 30, 60, { group: 'g1' }), rect('c', 30, 10, 30, 30, { group: 'g1' }),
      rect('d', 5, 5, 10, 10, { hidden: true }),
    ] });
    const [a, b, c, d] = doc.frames[0]!.children;
    expect([a!.x, a!.y]).toEqual([20, 40]);
    // The group is 60 wide and 60 high: after a (20 + 40 + 10), centred across (100 - 40 - 60) / 2 + 20.
    expect([b!.x, b!.y, c!.x, c!.y]).toEqual([70, 20, 100, 30]);
    expect([d!.x, d!.y]).toEqual([5, 5]);
    expect(doc.frames[0]!.groups).toEqual([{ id: 'g1', name: 'Pair' }]);
  });

  it('hugs its layers in a column, and keeps the layout and groups through a write', () => {
    const doc = read({ id: 'f1', x: 0, y: 0, w: 999, h: 999, layout: { dir: 'column', gap: 8, pad: 12, align: 'end', hug: true }, children: [rect('a', 0, 0, 100, 20), rect('b', 0, 0, 60, 30, { group: 'g9' })] });
    const f = doc.frames[0]!;
    expect([f.w, f.h]).toEqual([124, 82]);
    expect(f.children.map((n) => [n.x, n.y])).toEqual([[12, 12], [52, 40]]);
    // An unnamed group gets a name.
    expect(f.groups).toEqual([{ id: 'g9', name: 'Group 1' }]);
    const again = read(JSON.parse(writeDesign(doc)).frames[0]);
    expect(again.frames[0]!.layout).toEqual({ dir: 'column', gap: 8, pad: 12, align: 'end', hug: true });
    expect(again.frames[0]!.children[1]!.group).toBe('g9');
  });

  it('groups picked layers together where the front-most was, and ungroups them', () => {
    const doc = read({ id: 'f1', children: [rect('a', 0, 0, 1, 1), rect('b', 0, 0, 1, 1), rect('c', 0, 0, 1, 1), rect('d', 0, 0, 1, 1)] });
    const g = groupLayers(doc, ['a', 'c'])!;
    expect(doc.frames[0]!.children.map((n) => n.id)).toEqual(['b', 'a', 'c', 'd']);
    expect(withGroup(doc, 'a')).toEqual(['a', 'c']);
    expect(withGroup(doc, 'b')).toEqual(['b']);
    expect(doc.frames[0]!.groups).toEqual([{ id: g, name: 'Group 1' }]);
    expect(ungroup(doc, g)).toEqual(['a', 'c']);
    expect(doc.frames[0]!.groups).toBeUndefined();
  });

  it('after a drag, orders an auto layout frame by where its layers are', () => {
    const doc = read({ id: 'f1', layout: { dir: 'row', gap: 0, pad: 0, align: 'start' }, children: [rect('a', 0, 0, 10, 10), rect('b', 0, 0, 10, 10), rect('c', 0, 0, 10, 10)] });
    const f = doc.frames[0]!;
    f.children[0]!.x = 25; // a dropped after c's middle
    orderByPlace(f);
    layoutFrame(f);
    expect(f.children.map((n) => `${n.id}${n.x}`)).toEqual(['b0', 'c10', 'a20']);
  });
});

describe('text type and text styles', () => {
  const doc = () => { const r = parseDesign(JSON.stringify({ version: 1, textStyles: [{ name: 'Heading', font: 'Georgia', size: 32, weight: 700, lineHeight: 1.1, letter: -0.5 }], frames: [{ id: 'f1', children: [
    { id: 'a', type: 'text', name: 'A', text: 'Hi', size: 14, font: 'JetBrains Mono', lineHeight: 1.6, letter: 1, decoration: 'underline', case: 'upper' },
    { id: 'b', type: 'text', name: 'B', text: 'Title', textStyle: 'Heading' },
    { id: 'c', type: 'rect', name: 'C', font: 'Arial' },
  ] }] })); if (!('doc' in r)) throw new Error(r.error); return r.doc; };

  it('reads a text layer’s own type, and a text style’s for one that uses it', () => {
    const d = doc();
    const [a, b, c] = d.frames[0]!.children;
    expect(typeOf(a!, d)).toEqual({ font: 'JetBrains Mono', size: 14, weight: 400, lineHeight: 1.6, letter: 1 });
    expect([a!.decoration, a!.case]).toEqual(['underline', 'upper']);
    expect(typeOf(b!, d)).toEqual({ font: 'Georgia', size: 32, weight: 700, lineHeight: 1.1, letter: -0.5 });
    expect(c!.font).toBeUndefined();
    const again = parseDesign(writeDesign(d));
    if (!('doc' in again)) throw new Error(again.error);
    expect(again.doc.textStyles).toEqual(d.textStyles);
    expect(again.doc.frames[0]!.children[0]).toEqual(a);
  });

  it('changing the type of a styled layer takes it off the style, keeping the rest of the style’s type', () => {
    const d = doc();
    const b = d.frames[0]!.children[1]!;
    setType(b, d, { size: 40 });
    expect(b.textStyle).toBeUndefined();
    expect(typeOf(b, d)).toEqual({ font: 'Georgia', size: 40, weight: 700, lineHeight: 1.1, letter: -0.5 });
  });

  it('gives each family a fallback of its kind', () => {
    expect(fontStack('Georgia')).toBe('"Georgia", serif');
    expect(fontStack('Courier New')).toBe('"Courier New", monospace');
    expect(fontStack('Inter')).toBe('"Inter", sans-serif');
    expect(fontStack('System UI')).toBe('system-ui, sans-serif');
  });
});

describe('rotation, shadows, blur and gradients', () => {
  const read = () => { const r = parseDesign(JSON.stringify({ version: 1, styles: [{ name: 'Primary', color: '#5856d6' }], frames: [{ id: 'f1', gradient: { angle: 90, from: '#ffffff', to: 'style:Primary' }, shadow: { y: 8 }, children: [
    { id: 'a', type: 'rect', name: 'A', rotate: 270, shadow: { x: 2, y: 6, blur: 20, spread: 1, color: '#00000080' }, blur: 4, gradient: { angle: 45, from: '#ff0000', to: '#0000ff' } },
    { id: 'b', type: 'text', name: 'B', text: 'Hi', rotate: 720, gradient: { angle: 0, from: '#ffffff', to: '#000000' }, shadow: { blur: 2 } },
    { id: 'c', type: 'rect', name: 'C', blur: -3 },
  ] }] })); if (!('doc' in r)) throw new Error(r.error); return r.doc; };

  it('reads effects, keeping rotation within a half turn either way', () => {
    const d = read();
    const [a, b, c] = d.frames[0]!.children;
    expect(a!.rotate).toBe(-90);
    expect(a!.shadow).toEqual({ x: 2, y: 6, blur: 20, spread: 1, color: '#00000080' });
    expect(a!.blur).toBe(4);
    expect(a!.gradient).toEqual({ angle: 45, from: '#ff0000', to: '#0000ff' });
    expect(b!.rotate).toBeUndefined();
    expect(b!.gradient).toBeUndefined();
    expect(b!.shadow?.blur).toBe(2);
    expect(c!.blur).toBeUndefined();
    expect(d.frames[0]!.shadow).toEqual({ x: 0, y: 8, blur: 12, spread: 0, color: '#00000040' });
  });

  it('writes effects back as they were read', () => {
    const d = read();
    const again = parseDesign(writeDesign(d));
    if (!('doc' in again)) throw new Error(again.error);
    expect(again.doc.frames[0]).toEqual(d.frames[0]);
  });

  it('draws a gradient across the whole box at its angle', () => {
    const d = read();
    expect(gradientCss(d.frames[0]!.gradient!, d.styles)).toBe('linear-gradient(90deg, #ffffff, #5856d6)');
    const down = gradientLine(180, 100, 50);
    expect([down.x0, down.y0, down.x1, down.y1].map(v => Math.round(v) + 0)).toEqual([50, 0, 50, 50]);
    const right = gradientLine(90, 100, 50);
    expect([right.x0, right.y0, right.x1, right.y1].map(v => Math.round(v) + 0)).toEqual([0, 25, 100, 25]);
  });
});

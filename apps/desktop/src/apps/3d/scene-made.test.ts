import assert from 'node:assert/strict';
import { test } from 'vitest';
import { bypassed, copiesOf, countOf, flat, framesOf, grouped, inFrame, nodesOf, newNode, putBetween, readGroup, readNodes, rowOf, shownBy, specOf, turnedInto, turnedTo, ungrouped, valueOf, without, withLevel } from './scene-nodes';
import { parseScene, writeScene, geometryOf, type SceneObject } from './scene-format';
import { laid } from './scene-lay';
import { MADE, OVER, RULE, STARTS, another, madeName, readRecipe } from './scene-made';
import { shapeOf } from './scene-modifiers';

const cube = (material: unknown, more: object = {}): SceneObject => parseScene(JSON.stringify({ objects: [{ id: 'a', name: 'A', kind: 'cube', at: [0, 0, 0], turn: [0, 0, 0], scale: [1, 1, 1], material, ...more }] })).objects[0]!;
const span = (uvs: Float32Array, k: 0 | 1) => { const v = [...uvs].filter((_, i) => i % 2 === k); return Math.max(...v) - Math.min(...v); };

test('every start is a whole recipe within its bounds, with a name of its own', () => {
  for (const s of STARTS) { assert.deepEqual(readRecipe(s.recipe), s.recipe, s.name); assert.equal(madeName(s.recipe), s.name); assert.equal(s.recipe.values.length, RULE[s.recipe.rule].turns.length); }
});
test('a recipe is read from a start and what differs, its numbers by the names of the sliders; nonsense is left out', () => {
  const r = readRecipe({ from: 'Old boards', values: { knots: 1, 'board width': 99, other: 3 }, over: [{ kind: 'moss', much: 0.2 }, { kind: 'lava' }] })!;
  assert.equal(r.rule, 'wood'); assert.equal(r.values[2], 1); assert.equal(r.values[0], 0.6); assert.equal(r.values[3], 0.9); assert.deepEqual(r.over.map((o) => o.kind), ['moss']);
  assert.equal(readRecipe({ rule: 'cheese' }), null); assert.equal(readRecipe(null), null);
  assert.deepEqual(readRecipe({ rule: 'brick', colours: ['red', '#ABCDEF'], metres: -4 })!.colours.slice(0, 2), ['#7c4031', '#abcdef']);
});
test('a scene keeps the recipe, and its pictures come from it again', () => {
  const doc = parseScene(JSON.stringify({ objects: [{ id: 'a', kind: 'cube', material: { made: { from: 'Brick', seed: 7 }, coat: 0.5 } }] })), m = doc.objects[0]!.material!;
  for (const k of ['texture', 'bumps', 'shine'] as const) assert.match(m[k]!, MADE);
  const text = writeScene(doc); assert.ok(!text.includes('made:')); assert.deepEqual(parseScene(text).objects[0]!.material, m); assert.equal(m.made!.seed, 7); assert.equal(m.coat, 0.5);
});
test('it lies at its real size, however large the thing is', () => {
  const made = { from: 'Brick', metres: 0.5 }, small = shapeOf(cube({ made }))!, large = shapeOf(cube({ made }, { scale: [3, 1, 1] }))!;
  assert.equal(Math.round(span(small.uvs!, 0) * 100) / 100, 4); assert.equal(Math.round(span(large.uvs!, 0) * 100) / 100, 12); assert.equal(Math.round(span(large.uvs!, 1) * 100) / 100, 4);
  assert.equal(small.indices.length, 36);
});
test('round a wall it goes a whole number of times, with no piece that runs back across it', () => {
  const o = { ...cube({ made: { from: 'Brick', metres: 1 } }), kind: 'cylinder' as const, smooth: true as const }, g = laid(geometryOf(o)!, o, 1);
  for (let t = 0; t < g.indices.length; t += 3) if (Math.abs(g.normals[g.indices[t]! * 3 + 2]!) < 0.5) { const u = [0, 1, 2].map((k) => g.uvs![g.indices[t + k]! * 2]!); assert.ok(Math.max(...u) - Math.min(...u) < 0.5); }
});
test('another one is the same stuff in other numbers, still within its bounds', () => {
  let n = 0; const chance = () => (n = (n * 9301 + 49297) % 233280) / 233280, r = STARTS.find((s) => s.name === 'Mossy rock')!.recipe;
  for (let i = 0; i < 50; i++) { const a = another(r, 1, chance); assert.deepEqual(readRecipe(a), a); assert.equal(a.rule, 'rock'); assert.equal(a.over.length, 1); }
  assert.deepEqual({ ...another(r, 0, chance), seed: 0 }, { ...r, seed: 0 });
});

test('as nodes it is the same row, and the sliders come back until it is wired otherwise', () => {
  for (const { recipe } of STARTS) { const row = rowOf(nodesOf(recipe))!; assert.deepEqual(row, { rule: recipe.rule, values: recipe.values, colours: recipe.colours, over: recipe.over }); }
  const nodes = nodesOf(STARTS[2].recipe); nodes[1]!.wires.much = ['n1', 'height'];
  assert.equal(rowOf(nodes), null);
});
test('nodes read from a file: unknown ones and wires that do not fit or go round are left out', () => {
  const read = readRecipe({ from: 'Brick', nodes: [{ id: 'a', kind: 'clouds', values: { Size: 0.5 } }, { id: 'x', kind: 'nonsense' }, { id: 'b', kind: 'bend', wires: { a: ['a', 'v'], by: ['c', 'v'] } }, { id: 'c', kind: 'soften', wires: { a: ['b', 'v'] } }, { id: 'end', kind: 'material', wires: { all: ['a', 'v'], height: ['c', 'v'] } }] })!;
  assert.deepEqual(read.nodes!.map((n) => [n.id, Object.keys(n.wires)]), [['a', []], ['b', ['a', 'by']], ['c', []], ['end', ['height']]]);
  assert.equal(read.nodes![0]!.values[0], 0.5);
  assert.deepEqual(readRecipe(JSON.parse(JSON.stringify(read))), read);
});
const mossy = () => nodesOf(STARTS[2].recipe);
test('a node switched off is passed by and kept, and the sliders wait until it is on again', () => {
  const nodes = mossy().map((x) => (x.id === 'n2' ? { ...x, off: true as const } : x)), now = bypassed(nodes);
  assert.deepEqual(now.find((x) => x.id === 'end')!.wires, { all: ['n1', 'all'] }); assert.deepEqual(now.find((x) => x.id === 'n2')!.wires, { a: ['n1', 'all'] });
  assert.equal(rowOf(nodes), null); assert.deepEqual(readNodes(JSON.parse(JSON.stringify(nodes))), nodes);
  // Two in a row: the wire goes past both.
  assert.deepEqual(bypassed(turnedInto([...nodes, { ...newNode('dirt', 'n3', 0, 0), off: true as const, wires: { a: ['n2', 'all'] as const } }].map((x) => (x.id === 'end' ? { ...x, wires: { all: ['n3', 'all'] as const } } : x)), 'x', 'moss')).find((x) => x.id === 'end')!.wires, { all: ['n1', 'all'] });
});
test('a node put in a wire goes between its ends, and only where it fits', () => {
  const nodes = [...mossy(), newNode('dirt', 'd', 0, 0), newNode('levels', 'l', 0, 0)], next = putBetween(nodes, 'd', 'end', 'all')!;
  assert.deepEqual(next.find((x) => x.id === 'd')!.wires, { a: ['n2', 'all'] }); assert.deepEqual(next.find((x) => x.id === 'end')!.wires, { all: ['d', 'all'] });
  const [n2, d, end] = ['n2', 'd', 'end'].map((id) => next.find((x) => x.id === id)!.x); assert.ok(d! - n2! >= 200 && end! - d! >= 200);
  assert.equal(putBetween(nodes, 'l', 'end', 'all'), null); assert.equal(putBetween(nodes, 'end', 'n2', 'a'), null); assert.equal(putBetween(nodes, 'n1', 'end', 'all'), null);
});
test('a node made another kind keeps its wires and the settings they share', () => {
  const was = mossy().map((x) => (x.id === 'n2' ? { ...x, values: [0.77, ...x.values.slice(1)] } : x)), now = turnedInto(was, 'n2', 'dirt'), it = now.find((x) => x.id === 'n2')!;
  assert.equal(it.kind, 'dirt'); assert.equal(it.values[0], 0.77); assert.deepEqual(it.wires, { a: ['n1', 'all'] }); assert.equal(it.colours[0], OVER.dirt.colour);
  assert.deepEqual(now.find((x) => x.id === 'end')!.wires, { all: ['n2', 'all'] });
  // What no longer fits is let go.
  assert.deepEqual(turnedInto(was, 'n2', 'clouds').find((x) => x.id === 'end')!.wires, {});
});
test('copies of several are wired to one another, and to what they came from', () => {
  const { nodes, made } = copiesOf(mossy(), ['n1', 'n2', 'end'], [10, 20]), [a, b] = made.map((id) => nodes.find((x) => x.id === id)!);
  assert.equal(made.length, 2); assert.deepEqual(b!.wires, { a: [a!.id, 'all'] }); assert.equal(a!.x, 10); assert.equal(new Set(nodes.map((x) => x.id)).size, nodes.length);
  assert.deepEqual(copiesOf(mossy(), ['n2'], [0, 0]).nodes.at(-1)!.wires, { a: ['n1', 'all'] });
});
test('nodes in a frame share its name, and no two frames have one name', () => {
  const one = inFrame(mossy(), ['n1'], 'Stone'), two = inFrame(one, ['n2', 'end'], ' Stone ');
  assert.deepEqual(framesOf(two), [{ name: 'Stone', boxes: ['n1'] }, { name: 'Stone 2', boxes: ['n2', 'end'] }]);
  assert.deepEqual(readNodes(JSON.parse(JSON.stringify(two))), two); assert.deepEqual(framesOf(inFrame(two, ['n1', 'n2', 'end'], null)), []); assert.deepEqual(framesOf(inFrame(one, ['n1'], 'Stone')), framesOf(one));
});
test('taking a node away joins what it was between', () => {
  const left = without(nodesOf(STARTS[2].recipe), 'n2');
  assert.deepEqual(left.map((n) => n.id), ['n1', 'end']); assert.deepEqual(left[1]!.wires, { all: ['n1', 'all'] });
});
const end = (nodes: readonly { id: string; wires: object }[]) => nodes.find((x) => x.id === 'end')!.wires;
test('some of them as a group make what they made, with the first slider of each on its front', () => {
  const was = [...mossy(), { ...newNode('clouds', 'c', 0, 300) }].map((x) => (x.id === 'n2' ? { ...x, wires: { ...x.wires, much: ['c', 'v'] as const } } : x)), { nodes, id } = grouped(was, ['n2'], 'Mossy')!, g = nodes.find((x) => x.id === id)!;
  assert.deepEqual(specOf(g).ins.map((p) => p.name), ['On', 'How much']); assert.deepEqual(specOf(g).outs.map((p) => p.carries), ['material']); assert.deepEqual(end(nodes), { all: [id, 'o1'] });
  const now = flat(nodes), moss = now.find((x) => x.id === `${id}/n2`)!;
  assert.deepEqual(moss.wires, { a: ['n1', 'all'], much: ['c', 'v'] }); assert.deepEqual(end(now), { all: [`${id}/n2`, 'all'] });
  assert.deepEqual(specOf(g).settings.map((t) => t.name), ['Moss: patches']);
  assert.deepEqual(readNodes(JSON.parse(JSON.stringify(nodes))), nodes);
  // Taken apart, it is as it was.
  const { nodes: back, made } = ungrouped(nodes, id); assert.deepEqual(back.find((x) => x.id === made[0])!.wires, { a: ['n1', 'all'], much: ['c', 'v'] }); assert.deepEqual(end(back), { all: [made[0], 'all'] });
});
test('a slider on the front turns what is in it, and a wire into it goes there, through two groups', () => {
  const one = grouped(mossy(), ['n2'], 'Inner')!, two = grouped([...one.nodes, newNode('clouds', 'c', 0, 300)], [one.id], 'Outer')!, g = two.nodes.find((x) => x.id === two.id)!, t = specOf(g).settings[0]!;
  const turned = two.nodes.map((x) => (x === g ? { ...turnedTo(g, t.id, 0.9), wires: { ...g.wires, [t.id]: ['c', 'v'] as const } } : x)), moss = flat(turned).find((x) => x.kind === 'moss')!;
  assert.equal(valueOf(turned.find((x) => x.id === two.id)!, t.id), 0.9); assert.equal(moss.values[0], 0.9); assert.deepEqual(moss.wires, { a: ['n1', 'all'], much: ['c', 'v'] });
  assert.equal(shownBy(turned, []).get(two.id), moss.id); assert.equal(shownBy(turned, [two.id]).get(one.id), moss.id);
});
test('what stands between two goes into the group with them, and what a group no longer has is not wired', () => {
  const nodes = [...mossy(), { ...newNode('dirt', 'd', 0, 0), wires: { a: ['n2', 'all'] as const } }].map((x) => (x.id === 'end' ? { ...x, wires: { all: ['d', 'all'] as const } } : x)), { nodes: now, id } = grouped(nodes, ['n1', 'd'])!;
  assert.deepEqual(now.map((x) => x.id).sort(), ['end', id].sort());
  const g = now.find((x) => x.id === id)!, less = withLevel(now, [id], g.inside!.map((x) => (x.kind === 'out' ? { ...x, ports: [], wires: {} } : x))); assert.deepEqual(end(less), {});
  assert.deepEqual(withLevel(now, [id], without(g.inside!, 'n1')).find((x) => x.id === id)!.front!.map((f) => f.of), ['n2', 'd']);
});
test('a group switched off is passed by, and too many in groups are not read', () => {
  const { nodes, id } = grouped(mossy(), ['n2'])!; assert.deepEqual(end(flat(nodes.map((x) => (x.id === id ? { ...x, off: true as const } : x)))), { all: ['n1', 'all'] });
  const much = { id: 'g', kind: 'group', inside: [{ id: 'in', kind: 'in' }, { id: 'out', kind: 'out' }, ...Array.from({ length: 80 }, (_, i) => ({ id: `a${i}`, kind: 'clouds' }))] };
  assert.ok(countOf(readNodes([{ id: 'end', kind: 'material' }, much]) ?? []) <= 60); assert.equal(readGroup({ kind: 'group', inside: [] }), null); assert.equal(readGroup(nodes.find((x) => x.id === id))!.name, 'Group');
});

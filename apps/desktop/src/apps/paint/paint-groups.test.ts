import { describe, expect, it } from 'vitest';
import { changeGroup, groupSpan, groupsOf, moveGroup, moveInStack, placeGroup, placeLayer, putInNewGroup, shownAs, toggleReference, ungroup, type PaintGroup } from './paint-groups';

type L = { id: string; group?: PaintGroup; visible: boolean; opacity: number; reference?: boolean };
const G: PaintGroup = { id: 'g', name: 'Head', visible: true, opacity: 1 };
const H: PaintGroup = { id: 'h', name: 'Body', visible: true, opacity: 1 };
const l = (id: string, group?: PaintGroup): L => ({ id, visible: true, opacity: 1, ...(group ? { group } : {}) });
const shape = (ls: L[]) => ls.map((x) => (x.group ? `${x.id}:${x.group.id}` : x.id)).join(' ');

describe('layer groups', () => {
  const stack = () => [l('a'), l('b', G), l('c', G), l('d'), l('e', H), l('f', H), l('g')];

  it('a layer steps into a group next to it, through it, and out at its far edge', () => {
    let s = stack();
    s = moveInStack(s, 'a', 1);
    expect(shape(s)).toBe('a:g b:g c:g d e:h f:h g');
    s = moveInStack(s, 'a', 1);
    s = moveInStack(s, 'a', 1);
    expect(shape(s)).toBe('b:g c:g a:g d e:h f:h g');
    s = moveInStack(s, 'a', 1);
    expect(shape(s)).toBe('b:g c:g a d e:h f:h g');
    // The top layer of the stack in a group leaves it rather than staying put.
    expect(shape(moveInStack([l('x', G), l('y', G)], 'x', -1))).toBe('x y:g');
    expect(shape(moveInStack([l('x')], 'x', -1))).toBe('x');
  });

  it('a group moves as one, past a layer or a whole group', () => {
    expect(shape(moveGroup(stack(), 'g', -1))).toBe('b:g c:g a d e:h f:h g');
    expect(shape(moveGroup(stack(), 'g', 1))).toBe('a d b:g c:g e:h f:h g');
    expect(shape(moveGroup(moveGroup(stack(), 'g', 1), 'g', 1))).toBe('a d e:h f:h b:g c:g g');
    expect(shape(moveGroup(stack(), 'h', -1))).toBe('a b:g c:g e:h f:h d g');
    expect(shape(moveGroup(moveGroup(stack(), 'h', -1), 'h', -1))).toBe('a e:h f:h b:g c:g d g');
    expect(shape(moveGroup(stack(), 'h', 1))).toBe('a b:g c:g d g e:h f:h');
    expect(groupSpan(stack(), 'h')).toEqual([4, 5]);
    expect(groupSpan(stack(), 'z')).toBeNull();
  });

  it('a layer dragged beside another joins that one\'s group, or leaves its own', () => {
    expect(shape(placeLayer(stack(), 'a', { layer: 'c' }, 'above'))).toBe('b:g a:g c:g d e:h f:h g');
    expect(shape(placeLayer(stack(), 'b', { layer: 'g' }, 'below'))).toBe('a c:g d e:h f:h g b');
    expect(shape(placeLayer(stack(), 'b', { layer: 'f' }, 'above'))).toBe('a c:g d e:h b:h f:h g');
    // On a group's own row: the upper half is outside it, the lower half is its top.
    expect(shape(placeLayer(stack(), 'g', { group: 'g' }, 'above'))).toBe('a g b:g c:g d e:h f:h');
    expect(shape(placeLayer(stack(), 'g', { group: 'g' }, 'below'))).toBe('a g:g b:g c:g d e:h f:h');
    expect(shape(placeLayer([l('x', G), l('y')], 'x', { group: 'g' }, 'above'))).toBe('x y');
    expect(shape(placeLayer([l('x', G), l('y')], 'x', { group: 'g' }, 'below'))).toBe('x:g y');
    expect(shape(placeLayer(stack(), 'a', { layer: 'a' }, 'below'))).toBe(shape(stack()));
  });

  it('a group dragged goes whole, and never inside another', () => {
    expect(shape(placeGroup(stack(), 'h', { layer: 'a' }, 'above'))).toBe('e:h f:h a b:g c:g d g');
    expect(shape(placeGroup(stack(), 'h', { layer: 'c' }, 'above'))).toBe('a e:h f:h b:g c:g d g');
    expect(shape(placeGroup(stack(), 'g', { group: 'h' }, 'below'))).toBe('a d e:h f:h b:g c:g g');
    expect(shape(placeGroup(stack(), 'g', { layer: 'b' }, 'below'))).toBe(shape(stack()));
  });

  it('is made, changed in every layer of it, and let go', () => {
    const made = putInNewGroup(stack(), 'd', 'Group 1');
    const g = made[3]!.group!;
    expect([g.name, g.visible, g.opacity, groupsOf(made).length]).toEqual(['Group 1', true, 1, 3]);
    const faded = changeGroup(stack(), 'g', { opacity: 0.5, visible: false });
    expect(faded[1]!.group).toBe(faded[2]!.group);
    expect(shownAs(faded[1]!)).toMatchObject({ visible: false, opacity: 0.5 });
    expect(shownAs({ ...faded[1]!, opacity: 0.5, group: { ...G, opacity: 0.5 } }).opacity).toBe(0.25);
    expect(shape(ungroup(stack(), 'g'))).toBe('a b c d e:h f:h g');
    expect('group' in ungroup(stack(), 'g')[1]!).toBe(false);
  });

  it('keeps one reference layer at most', () => {
    let s = toggleReference(stack(), 'd');
    expect(s.filter((x) => x.reference).map((x) => x.id)).toEqual(['d']);
    s = toggleReference(s, 'a');
    expect(s.filter((x) => x.reference).map((x) => x.id)).toEqual(['a']);
    s = toggleReference(s, 'a');
    expect(s.some((x) => x.reference)).toBe(false);
  });
});

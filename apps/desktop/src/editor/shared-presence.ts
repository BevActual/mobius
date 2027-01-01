// Other people editing a page of a shared folder (docs/design/mobius-server.md, "Sharing", 3c): their cursors and
// selections drawn in the page, and this person's sent to them. Positions are offsets in the page's text as the editor
// reads it (blocks joined by a new line), the same on every computer showing the same page.
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PmNode } from '@tiptap/pm/model';

/** One other person in the open page, as the host tells it (`mobius:presence`). */
export interface Someone { session: string; name: string; color: string; path: string; from: number; to: number; at: number }

/** How long a person stays shown without a word from them. They send one at least every SAY_EVERY. */
export const QUIET_AFTER = 45_000;
export const SAY_EVERY = 20_000;

/** The people still shown in a page: the newest word from each, none quiet too long, none in another page. */
export function present(all: readonly Someone[], path: string, now = Date.now()): Someone[] {
  const newest = new Map<string, Someone>();
  for (const p of all) {
    const had = newest.get(p.session);
    if (!had || p.at >= had.at) newest.set(p.session, p);
  }
  return [...newest.values()].filter((p) => p.path === path && now - p.at < QUIET_AFTER).sort((a, b) => a.name.localeCompare(b.name));
}

/** A position in the document as an offset in its text (blocks joined by a new line). */
export function offsetOf(doc: PmNode, pos: number): number {
  return doc.textBetween(0, Math.max(0, Math.min(pos, doc.content.size)), '\n', '\n').length;
}

/** The position an offset in the text is at: the end of the document when it is past it. */
export function posOf(doc: PmNode, offset: number): number {
  let left = offset;
  let found = -1;
  let first = true;
  doc.descendants((node, pos) => {
    if (found >= 0) return false;
    if (node.isBlock && node.isTextblock) {
      if (!first) {
        if (left === 0) { found = pos + 1; return false; }
        left -= 1;
      }
      first = false;
      const size = node.textContent.length;
      if (left <= size) { found = pos + 1 + textPos(node, left); return false; }
      left -= size;
      return false;
    }
    if (node.isLeaf && node.isBlock) {
      if (!first) left -= 1;
      first = false;
    }
    return true;
  });
  return found >= 0 ? found : doc.content.size;
}

/** Within a text block, the position (from its start) `chars` characters in, stepping over inline nodes. */
function textPos(block: PmNode, chars: number): number {
  let left = chars;
  let at = 0;
  let done = false;
  block.forEach((child) => {
    if (done) return;
    if (child.isText) {
      const n = child.text?.length ?? 0;
      if (left <= n) { at += left; done = true; return; }
      left -= n;
      at += n;
    } else {
      at += child.nodeSize;
    }
  });
  return at;
}

export const presenceKey = new PluginKey<DecorationSet>('shared-presence');

function decorations(state: EditorState, people: readonly Someone[]): DecorationSet {
  const marks: Decoration[] = [];
  for (const p of people) {
    const from = posOf(state.doc, p.from);
    const to = Math.max(from, posOf(state.doc, p.to));
    if (to > from) marks.push(Decoration.inline(from, to, { class: 'shared-selection', style: `background: color-mix(in srgb, ${p.color} 22%, transparent)` }));
    marks.push(Decoration.widget(to, () => caret(p), { key: `caret-${p.session}-${p.color}-${p.name}`, side: 1 }));
  }
  return DecorationSet.create(state.doc, marks);
}

function caret(p: Someone): HTMLElement {
  const bar = document.createElement('span');
  bar.className = 'shared-caret';
  bar.style.setProperty('--who', p.color);
  bar.setAttribute('aria-label', `${p.name} is here`);
  const name = document.createElement('span');
  name.className = 'shared-caret-name';
  name.textContent = p.name;
  bar.append(name);
  return bar;
}

/** Draws `people()` in the page; told to look again with a transaction carrying `presenceKey` meta. */
export const SharedPresence = (people: () => readonly Someone[]) => Extension.create({
  name: 'sharedPresence',
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key: presenceKey,
      state: {
        init: (_, state) => decorations(state, people()),
        apply: (tr, old, _before, state) => (tr.getMeta(presenceKey) ? decorations(state, people()) : old.map(tr.mapping, tr.doc)),
      },
      props: { decorations: (state) => presenceKey.getState(state) },
    })];
  },
});

/** The name this person shows as to the people they share with (Settings › Sync › Invite… keeps it). */
export function myName(): string {
  try { return window.localStorage.getItem('mobius.share.from')?.trim() || 'Someone'; } catch { return 'Someone'; }
}

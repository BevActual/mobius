import { afterEach, describe, expect, it } from 'vitest';
import { Schema } from '@tiptap/pm/model';
import { EditorState, type Plugin, type Transaction } from '@tiptap/pm/state';
import { history, undo } from '@tiptap/pm/history';
import { LiveDocument, stopLiveHeartbeat, type LiveApi, type LiveEditor } from './live-document';
import { host } from './live-host.fake';

const schema = new Schema({ nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'text*', toDOM: () => ['p', 0] }, text: {} } });
const docOf = (text: string) => schema.node('doc', null, [schema.node('paragraph', null, text ? [schema.text(text)] : [])]);

/** An editor without a view: a state with undo, and the live document wired to it as Notes and Docs do. */
function window_(api: LiveApi, path: string, text: string) {
  let state = EditorState.create({ doc: docOf(text), plugins: [history()] });
  const owner: boolean[] = [];
  const editor: LiveEditor = {
    state: () => state,
    dispatch: (tr: Transaction) => { state = state.apply(tr); if (tr.docChanged && !tr.getMeta('mobius-live') && !tr.getMeta('collab$')) live.changed(); },
    plugin: (add: Plugin | null, remove?: Plugin) => {
      const plugins = state.plugins.filter((p) => p !== remove);
      state = state.reconfigure({ plugins: add ? [...plugins, add] : plugins });
    },
  };
  const live = new LiveDocument(api, path, editor, (o) => owner.push(o));
  const type = (at: number, words: string) => editor.dispatch(state.tr.insertText(words, at));
  const text_ = () => state.doc.textContent;
  const undoHere = () => undo(state, (tr) => editor.dispatch(tr));
  return { live, type, text: text_, undo: undoHere, owner, state: () => state };
}

afterEach(() => stopLiveHeartbeat());

describe('the live copy of a document', () => {
  it('shows what is typed in one window in the other, and both end the same when they type at once', async () => {
    const { api, flush } = host();
    const main = window_(api, 'notes/Work/Plan.md', 'One thing.');
    await main.live.start();
    // The second window read the file before the first had typed; it starts from the live copy instead.
    main.type(11, ' Two.');
    await flush();
    const second = window_(api, 'notes/Work/Plan.md', 'One thing.');
    await second.live.start();
    expect(second.text()).toBe('One thing. Two.');
    expect(main.owner).toEqual([true]);
    expect(second.owner).toEqual([]);

    main.type(1, 'A ');
    second.type(16, ' Three.');
    await flush();
    expect(main.text()).toBe(second.text());
    expect(main.text()).toBe('A One thing. Two. Three.');
  });

  it('keeps what is typed before the copy has come', async () => {
    const { api, flush } = host();
    const main = window_(api, 'notes/Work/Plan.md', 'One thing.');
    await main.live.start();
    main.type(11, ' Two.');
    await flush();
    const second = window_(api, 'notes/Work/Plan.md', 'One thing.');
    const joining = second.live.start();
    second.type(1, 'Mine: ');
    await joining;
    await flush();
    expect(second.text()).toBe('Mine: One thing. Two.');
    expect(main.text()).toBe('Mine: One thing. Two.');
  });

  it("undo in a window takes back only what was typed there, with the other window's typing kept", async () => {
    const { api, flush } = host();
    const main = window_(api, 'docs/Brief.md', 'Hello');
    await main.live.start();
    const second = window_(api, 'docs/Brief.md', 'Hello');
    await second.live.start();
    main.type(6, ' world');
    await flush();
    second.type(1, 'Oh, ');
    await flush();
    expect(main.text()).toBe('Oh, Hello world');
    main.undo();
    await flush();
    expect(main.text()).toBe('Oh, Hello');
    expect(second.text()).toBe('Oh, Hello');
  });

  it('passes the saving to the next window when the owner closes, and nothing typed is lost', async () => {
    const { api, flush } = host();
    const main = window_(api, 'notes/A.md', 'x');
    await main.live.start();
    const second = window_(api, 'notes/A.md', 'x');
    await second.live.start();
    second.type(2, 'yz');
    await flush();
    main.live.stop();
    await flush();
    expect(second.owner).toEqual([true]);
    expect(second.text()).toBe('xyz');
    // A window opened now starts from the live copy the second window still has.
    const third = window_(api, 'notes/A.md', 'x');
    await third.live.start();
    expect(third.text()).toBe('xyz');
  });

  it('starts from the file again once every window has closed it', async () => {
    const { api, docs } = host();
    const only = window_(api, 'notes/B.md', 'b');
    await only.live.start();
    only.live.stop();
    expect(docs.has('notes/B.md')).toBe(false);
  });
});

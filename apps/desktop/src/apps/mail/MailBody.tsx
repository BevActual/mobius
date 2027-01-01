import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { EditorContent } from '@tiptap/react';
import { useSteadyEditor } from '../../editor/editor-steady';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { PageOrderedList } from '../../common/pages/list-read';
import { Placeholder } from '@tiptap/extensions';
import { swapWords } from '../../mobius/second-look-edit';
import { ownMarked } from '../../common/library/note-files';
import { Button, Dialog, TextField } from '../../ui';

/** What the draft asks of the message box: formatting, a snippet at the caret, the caret to the start. */
export interface MailBodyHandle {
  format: (how: 'bold' | 'italic' | 'link' | 'bullets' | 'numbers') => void;
  /** Puts plain text in where the caret is (what is chosen is replaced), lines kept. */
  put: (text: string) => void;
  /** One thing written in place of another, where it stands (Second look). False when it is not there. */
  swap: (old: string, now: string, line: string) => boolean;
  focusStart: () => void;
  focus: () => void;
  /** Where the caret is on screen, for a menu opened from the keyboard. */
  caretPoint: () => { x: number; y: number } | null;
}

/** A web or mail address as typed: "example.com" becomes https://example.com, "lee@x.com" a mailto:. */
export function linkAddress(typed: string): string | null {
  const t = typed.trim();
  if (!t || /\s/.test(t)) return null;
  if (/^(https?:|mailto:)/i.test(t)) return t;
  if (/^[^@/]+@[^@/]+\.[^@/]+$/.test(t)) return `mailto:${t}`;
  if (/^[\w-]+(\.[\w-]+)+([/?#].*)?$/.test(t)) return `https://${t}`;
  return null;
}

/**
 * The message as it will read: bold, italic, links and lists shown as they go out, typed with the usual keys
 * (Ctrl+B, Ctrl+I, Ctrl+Shift+8 and 7) or the Draft tab. It is kept as Markdown, which the host sends as HTML beside
 * the plain text (crates/mobius-host/src/apps/mail/rich.rs). `value` is only what the person writes: a signature or quote
 * stays outside (mail-body.ts).
 */
/** Which formatting the caret is in, for the Draft tab's buttons to show pressed. */
export type MailMarks = Partial<Record<'bold' | 'italic' | 'link' | 'bullets' | 'numbers', boolean>>;

export function MailBody({ value, onChange, onBlur, onSnippets, onSend, onMarks, handle }: {
  value: string;
  onMarks?: (marks: MailMarks) => void;
  onChange: (markdown: string) => void;
  onBlur: () => void;
  onSnippets: (x: number, y: number) => void;
  onSend: () => void;
  handle: Ref<MailBodyHandle>;
}) {
  // The Markdown the editor last gave or was given, so a change from elsewhere is told from typing.
  const known = useRef(value);
  const [linking, setLinking] = useState<{ text: string; address: string } | null>(null);
  const live = useRef({ onChange, onBlur, onSnippets, onSend, onMarks });
  live.current = { onChange, onBlur, onSnippets, onSend, onMarks };
  const askLink = () => {
    if (!editor) return;
    const { from, to } = editor.state.selection;
    const current = editor.getAttributes('link').href as string | undefined;
    setLinking({ text: editor.state.doc.textBetween(from, to, ' '), address: current?.replace(/^mailto:/, '') ?? '' });
  };
  const editor = useSteadyEditor({
    // Tiptap's own few rules are in editor-base.css, always loaded: injected, they were taken out when the last editor
    // closed and put back when the next one opened, and each time the whole window was styled again (editor-base.css).
    injectCSS: false,
    extensions: [
      StarterKit.configure({ orderedList: false, link: { openOnClick: false, autolink: true, protocols: ['mailto'] } }),
      PageOrderedList,
      Markdown.configure({ marked: ownMarked() }),
      Placeholder.configure({ placeholder: 'Write your message' }),
    ],
    content: value,
    contentType: 'markdown',
    editorProps: {
      attributes: { class: 'mail-body', role: 'textbox', 'aria-label': 'Message', 'aria-multiline': 'true', spellcheck: 'true' },
      handleKeyDown: (_view, e) => {
        const mod = e.ctrlKey || e.metaKey;
        if (mod && !e.shiftKey && e.key === ';') { e.preventDefault(); const p = caret(); live.current.onSnippets(p?.x ?? 0, p?.y ?? 0); return true; }
        if (mod && e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); askLink(); return true; }
        if (mod && e.key === 'Enter') { e.preventDefault(); live.current.onSend(); return true; }
        return false;
      },
    },
    onUpdate: ({ editor: e }) => {
      const md = e.getMarkdown().replace(/\n+$/, '');
      known.current = md;
      live.current.onChange(md);
    },
    onBlur: () => live.current.onBlur(),
    onTransaction: ({ editor: e }) => {
      live.current.onMarks?.({ bold: e.isActive('bold'), italic: e.isActive('italic'), link: e.isActive('link'), bullets: e.isActive('bulletList'), numbers: e.isActive('orderedList') });
    },
  });
  // A change from outside (another draft, Mobius's text): read again; typing here is not read back.
  useEffect(() => {
    if (!editor || value === known.current) return;
    known.current = value;
    editor.commands.setContent(value, { contentType: 'markdown', emitUpdate: false });
  }, [editor, value]);
  const caret = () => {
    if (!editor) return null;
    const at = editor.view.coordsAtPos(editor.state.selection.from);
    return { x: at.left, y: at.bottom + 4 };
  };
  useImperativeHandle(handle, () => ({
    format: (how) => {
      if (!editor) return;
      const c = editor.chain().focus();
      if (how === 'bold') c.toggleBold().run();
      else if (how === 'italic') c.toggleItalic().run();
      else if (how === 'bullets') c.toggleBulletList().run();
      else if (how === 'numbers') c.toggleOrderedList().run();
      else askLink();
    },
    put: (text) => {
      if (!editor) return;
      const lines = text.split('\n');
      // Each line its own line, as typed: a hard break between them, a new paragraph at a blank line.
      const content = lines.map((l) => (l ? { type: 'text', text: l } : null));
      const nodes: Array<{ type: string; text?: string }> = [];
      content.forEach((n, i) => { if (i > 0) nodes.push({ type: 'hardBreak' }); if (n) nodes.push(n); });
      editor.chain().focus().insertContent(nodes).run();
    },
    swap: (old, now, line) => swapWords(editor, old, now, line),
    focusStart: () => { editor?.commands.focus('start', { scrollIntoView: false }); },
    focus: () => { editor?.commands.focus(); },
    caretPoint: caret,
  }), [editor]); // eslint-disable-line react-hooks/exhaustive-deps
  const putLink = () => {
    if (!editor || !linking) return;
    const href = linkAddress(linking.address);
    if (!href) return;
    const c = editor.chain().focus().extendMarkRange('link');
    if (editor.state.selection.empty && !editor.isActive('link')) {
      const text = linking.text || linking.address.trim();
      c.insertContent({ type: 'text', text, marks: [{ type: 'link', attrs: { href } }] }).run();
    } else c.setLink({ href }).run();
    setLinking(null);
  };
  return (
    <>
      <EditorContent editor={editor} className="mail-body-wrap" />
      {linking && (
        <Dialog open onOpenChange={(o) => { if (!o) { setLinking(null); editor?.commands.focus(); } }} title="Link"
          actions={<>
            {editor?.isActive('link') && <Button onClick={() => { editor.chain().focus().extendMarkRange('link').unsetLink().run(); setLinking(null); }}>Remove link</Button>}
            <Button onClick={() => { setLinking(null); editor?.commands.focus(); }}>Cancel</Button>
            <Button kind="primary" disabled={!linkAddress(linking.address)} onClick={putLink}>Link</Button>
          </>}>
          <form className="mail-link-form" onSubmit={(e) => { e.preventDefault(); putLink(); }}>
            <TextField label="Address" value={linking.address} placeholder="example.com" onChange={(address) => setLinking({ ...linking, address })} />
            <button type="submit" hidden />
          </form>
        </Dialog>
      )}
    </>
  );
}

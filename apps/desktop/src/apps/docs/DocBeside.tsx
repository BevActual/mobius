import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useEditorState, type Editor } from '@tiptap/react';
import { DOC_COLOURS } from './doc-look';
import { chosenPicture, croppingNow, PICTURE_PLACES, PICTURE_WIDTHS, placedLook } from '../../common/pages/doc-picture';
import { givePicked } from '../../common/between/from-page';
import { addTasks, linesChosen, onChecklist, toDoIn } from './doc-tasks';
import { tasksLabel } from '../../common/time/make-tasks';
import { MobiusMark } from '../../common/basics/MobiusMark';
import { BAR_ICONS as I, Menu, Popover, type MenuEntry } from '../../ui';

/**
 * The tools for what is chosen in the page, right beside it (docs/design/guide.md, The top bar): the words' marks, Link,
 * Comment and Ask over chosen words; a picture's own over the picture; rows and columns over the table the cursor is in.
 * The top bar stays still. It stands in the sheet, so it scrolls with what it belongs to.
 */
type On = 'words' | 'picture' | 'table';
const GAP = 8;

export function DocBeside({ editor, viewing, busy, mod, onLink, onComment, onAsk, onFile, from }: {
  editor: Editor;
  /** Just reading: only Comment and Ask. */
  viewing: boolean;
  /** A comment is being written: it has the place beside the words. */
  busy: boolean;
  mod: string;
  onLink: () => void;
  onComment?: (() => void) | undefined;
  onAsk?: (() => void) | undefined;
  onFile?: (() => void) | undefined;
  /** The document, when its lines can go on to Tasks and other apps. */
  from?: { path: string; title: () => string } | undefined;
}) {
  const s = useEditorState({ editor, selector: ({ editor: e }) => {
    const { from, to, empty } = e.state.selection;
    const image = e.isActive('image');
    const chosen = empty || image ? '' : e.state.doc.textBetween(from, to, '\n').trim();
    // A new document's title stands chosen to be typed over: nothing to do to it yet.
    const words = chosen.length >= 2 && !(chosen === 'Untitled' && from <= 1);
    return {
      // Lines of a checklist can become tasks, and several lines go on to another app; a word or two is left alone.
      toDo: words && from && window.mobius.tasks && onChecklist(e.state) ? toDoIn(e.state).length : 0, several: Boolean(words && from) && linesChosen(e.state) > 1,
      on: (image ? (viewing ? null : 'picture') : words ? 'words' : !viewing && e.isActive('table') ? 'table' : null) as On | null, from, to,
      bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), highlight: e.isActive('highlight'), link: e.isActive('link'),
      color: (e.getAttributes('wordsLook').color as string | null) ?? null, alt: image ? String(e.getAttributes('image').alt ?? '') : '',
      picture: image ? chosenPicture(e.state) : null, cropping: croppingNow(e.state) !== null,
    };
  } });
  // Shown only while the page (or this bar, or its menu) has the keyboard, and not while words are still being dragged over.
  const [here, setHere] = useState(false);
  const [dragging, setDragging] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const dom = editor.view.dom;
    const inside = (n: EventTarget | null) => n instanceof Element && (dom.contains(n) || Boolean(bar.current?.contains(n)) || n.closest('.ui-menu, .ui-popover') !== null);
    const look = () => setHere(inside(document.activeElement));
    const away = (e: FocusEvent) => { if (e.relatedTarget) setHere(inside(e.relatedTarget)); else window.setTimeout(look, 0); };
    const down = () => setDragging(true), up = () => window.setTimeout(() => setDragging(false), 0);
    look();
    document.addEventListener('focusin', look);
    document.addEventListener('focusout', away);
    dom.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => { document.removeEventListener('focusin', look); document.removeEventListener('focusout', away); dom.removeEventListener('pointerdown', down); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
  }, [editor]);
  const on = here && !dragging && !busy ? s.on : null;

  const place = useCallback(() => {
    const el = bar.current, sheet = el?.offsetParent;
    if (!el || !sheet || editor.isDestroyed) return;
    const base = sheet.getBoundingClientRect(), me = el.getBoundingClientRect();
    const view = editor.view;
    const { from, to } = editor.state.selection;
    const at = view.domAtPos(from).node, near = at instanceof Element ? at : at.parentElement;
    const box = s.on === 'picture' ? ((view.nodeDOM(from) as Element | null)?.firstElementChild ?? null)?.getBoundingClientRect() : s.on === 'table' ? near?.closest('table')?.getBoundingClientRect() : undefined;
    const first = view.coordsAtPos(from), end = view.coordsAtPos(to);
    const top = box?.top ?? first.top, bottom = box?.bottom ?? end.bottom, left = box?.left ?? first.left;
    // Above what it belongs to, or under it where the window's top is in the way.
    const roof = (el.closest('.doc-scroll')?.getBoundingClientRect().top ?? 0) + (parseFloat(getComputedStyle(el).getPropertyValue('--bar-h')) || 0);
    const y = top - me.height - GAP < roof && bottom + me.height + GAP < window.innerHeight ? bottom + GAP : top - me.height - GAP;
    // A table's tools are there the whole time it is typed in, so they stand in the margin at its right, over nothing;
    // with no room there, they go above its right end, where the line before it has usually ended.
    if (s.on === 'table' && box) {
      const page = el.closest('.doc-scroll')?.getBoundingClientRect();
      const beside = page !== undefined && page.right - box.right >= me.width + 2 * GAP;
      el.style.left = `${Math.round((beside ? box.right + GAP : box.right - me.width) - base.left)}px`;
      el.style.top = `${Math.round((beside ? Math.max(box.top, roof + GAP) : y) - base.top)}px`;
      return;
    }
    el.style.left = `${Math.round(Math.max(4, Math.min(left - base.left - (box ? 0 : 24), base.width - me.width - 4)))}px`;
    el.style.top = `${Math.round(y - base.top)}px`;
  }, [editor, s.on]);
  useLayoutEffect(place);
  // A picture's size changes after this is drawn (its file is read, its crop opens): the bar goes along.
  useEffect(() => {
    const figure = on === 'picture' ? editor.view.nodeDOM(s.from) : null;
    if (!(figure instanceof Element)) return undefined;
    const watch = new ResizeObserver(place);
    for (const el of [figure, figure.firstElementChild]) if (el) watch.observe(el);
    return () => watch.disconnect();
  }, [editor, on, s.from, place]);

  if (!on) return null;
  const run = (f: (c: ReturnType<Editor['chain']>) => ReturnType<Editor['chain']>) => () => { f(editor.chain().focus()).run(); };
  const keep = (e: { preventDefault: () => void }) => e.preventDefault();
  const icon = (label: string, title: string, picture: React.ReactNode, act: () => void, pressed?: boolean) => (
    <button key={label} type="button" aria-label={label} title={title} {...(pressed === undefined ? {} : { 'aria-pressed': pressed })} onPointerDown={keep} onClick={act}>{picture}</button>
  );
  const opens = (label: string, picture: React.ReactNode, entries: readonly MenuEntry[]) => <Menu key={label} label={label} entries={entries} trigger={<button type="button" aria-label={label} title={label}>{picture}</button>} />;
  const line = <i aria-hidden="true" />;
  const name = on === 'words' ? 'Chosen words' : on === 'picture' ? 'Picture' : 'Table';
  return (
    <div ref={bar} className="doc-tools" role="toolbar" aria-label={name} data-on={on}>
      {on === 'words' && <>
        {!viewing && <>
          {icon('Bold', `Bold (${mod}B)`, I.bold, run((c) => c.toggleBold()), s.bold)}
          {icon('Italic', `Italic (${mod}I)`, I.italic, run((c) => c.toggleItalic()), s.italic)}
          {icon('Underline', `Underline (${mod}U)`, I.underline, run((c) => c.toggleUnderline()), s.underline)}
          {opens('Text color', <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 12 10 3.500 14 12M7.300 9.300h5.400" /><path d="M4.500 16h11" className="one-colour" style={{ stroke: s.color ?? 'currentColor' }} /></svg>, [
            { label: 'Automatic', checked: !s.color, run: run((c) => c.setWordsLook({ color: undefined })) },
            ...DOC_COLOURS.map((k, i) => ({ label: k.name, checked: s.color === k.value, separated: i === 0, icon: <span className="doc-swatch" style={{ background: k.value }} aria-hidden="true" />, run: run((c) => c.setWordsLook({ color: k.value })) })),
            { label: 'Highlight', checked: s.highlight, separated: true, run: run((c) => c.toggleHighlight()) },
          ])}
          {line}
          <button type="button" aria-pressed={s.link} title={s.link ? 'Remove the link' : 'Link to a web page or another document'} onPointerDown={keep} onClick={onLink}>Link</button>
        </>}
        {onComment && <button type="button" title="Comment on these words" onPointerDown={keep} onClick={onComment}>Comment</button>}
        {s.toDo > 0 && <button type="button" title="Add them to Tasks, with their days" onPointerDown={keep} onClick={() => addTasks(toDoIn(editor.state), { path: from!.path, title: from!.title() })}>{tasksLabel(s.toDo)}</button>}
        {s.several && <button type="button" title="Put these lines in another document, a slide, a note or a whiteboard" onPointerDown={keep} onClick={() => givePicked(editor.state, { title: from!.title(), path: `docs/${from!.path}` })?.()}>Use in…</button>}
        {onAsk && <>{line}<button type="button" title="Ask Mobius about these words" onPointerDown={keep} onClick={onAsk}><MobiusMark size={16} />Ask</button></>}
      </>}
      {on === 'picture' && s.cropping && <>
        <button type="button" title="Show all of the picture again" onPointerDown={keep} onClick={run((c) => c.setPictureLook({ crop: undefined }))}>Whole picture</button>
        {line}<button type="button" title="Done (Enter); Esc puts back the crop it had" onPointerDown={keep} onClick={run((c) => c.stopCrop())}>Done</button>
      </>}
      {on === 'picture' && !s.cropping && <>
        {icon('Crop', 'Crop (or double-click the picture)', <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 2.5V14h11.5M2.5 6H14v11.5" /></svg>, run((c) => c.startCrop()))}
        {opens('Picture place', <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="5.5" width="7" height="7" rx="1.2" /><path d="M12.5 6.5H17M12.5 9.5H17M12.5 12.5H17M3 15.5h14" /></svg>, PICTURE_PLACES.map((p) => ({ label: p.label, checked: s.picture?.place === p.place, separated: p.place === 'beside left', run: run((c) => c.setPictureLook(placedLook(s.picture, p.place))) })))}
        {opens('Picture size', <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 3.5H3.5V8M12 16.5h4.5V12M4 4l4.5 4.5M16 16l-4.5-4.5" /></svg>, PICTURE_WIDTHS.map((w) => ({ label: w.label, checked: s.picture?.width === w.width, separated: w.width === undefined, run: run((c) => c.setPictureLook({ width: w.width })) })))}
        {line}
        <Popover label="Describe the picture" trigger={<button type="button" title="Say what it shows, for someone who can’t see it">Describe</button>}>
          <label className="one-field"><span>What the picture shows</span>
            <input autoFocus key={s.alt} defaultValue={s.alt} maxLength={300} placeholder="A sled on a test track" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); editor.chain().updateAttributes('image', { alt: e.currentTarget.value.trim() }).run(); } }}
              onBlur={(e) => { const alt = e.currentTarget.value.trim(); if (alt !== s.alt && !editor.isDestroyed) editor.chain().updateAttributes('image', { alt }).run(); }} />
          </label>
        </Popover>
        <button type="button" title="A numbered caption under it" onPointerDown={keep} onClick={run((c) => c.insertCaption())}>Caption</button>
        {onFile && <button type="button" title="Put another picture in its place" onPointerDown={keep} onClick={onFile}>Replace</button>}
        {line}{icon('Remove picture', 'Remove picture', I.trash, run((c) => c.deleteSelection()))}
      </>}
      {on === 'table' && <>
        {opens('Rows', I.row, [
          { label: 'Add a row above', run: run((c) => c.addRowBefore()) }, { label: 'Add a row below', run: run((c) => c.addRowAfter()) },
          { label: 'Delete the row', separated: true, run: run((c) => c.deleteRow()) },
        ])}
        {opens('Columns', I.column, [
          { label: 'Add a column before', run: run((c) => c.addColumnBefore()) }, { label: 'Add a column after', run: run((c) => c.addColumnAfter()) },
          { label: 'Delete the column', separated: true, run: run((c) => c.deleteColumn()) },
        ])}
        {line}{icon('Delete the table', 'Delete the table', I.trash, run((c) => c.deleteTable()))}
      </>}
    </div>
  );
}

/** The editor's menus. */
import { stepCodeFont } from '../code-font';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { IS_MAC, toggleComment } from '../code-edit';
import { selFrom, selTo, cursor, lineStarts, lineOf, insertText, editEach } from '../code-doc';
import { problemAt } from '../code-mobius';
import type { WithLanguageActions } from './languageActions';
import type { Later } from './later';

export function textMenus(w: WithLanguageActions, later: Later) {
  const {
    input, hoverTimer, setHover, posAt, doc, place, fileProblems, setMenu, smart, goDefinition, peekDefinition,
    goTypeDefinition, goImplementation, findReferences, findCallers, setProjectSymbols, onFix, quickFix, onHistory,
    onLocalHistory, canEdit, lsp, primary, apply, setNote, lang, extras, fontSize, suggestTold, vimOn, setVimOn,
    emmetMode, emmetOn, setEmmetOn, pasteFit, setPasteFit, wrapOn, setWrapOn, mapOn, setMapOn, tracked, blameOn,
    setBlameOn, lensOn, setLensOn, hintsOn, setHintsOn, semanticOn, setSemanticOn, setFontSize,
  } = w;
  /** A menu row's action, run once the menu has gone, with the keys back in the editor (a rename box then takes them). */
  const back = (run: () => void) => () => requestAnimationFrame(() => { input.current?.focus({ preventScroll: true }); run(); });
  /** The editor's right-click menu: language smarts first, then the clipboard. */
  const openMenu = (e: ReactMouseEvent) => {
    const { startRename, startInline, format, organize } = later;
    if ((e.target as HTMLElement).closest('.ed-hover, .ed-complete, .ed-rename, .ed-peek, .ed-inline')) return;
    e.preventDefault();
    window.clearTimeout(hoverTimer.current);
    setHover(null);
    input.current?.focus({ preventScroll: true });
    // A click outside the selection moves the cursor there first, as in VS Code.
    const at = posAt(e.clientX, e.clientY);
    const s = doc.current;
    if (!s.sels.some((x) => selFrom(x) <= at && at <= selTo(x))) place({ ...s, sels: [cursor(at)], primary: 0 });
    const head = doc.current.sels[doc.current.primary]!.head;
    const st = lineStarts(doc.current.text);
    const l = lineOf(st, head);
    const problem = problemAt(fileProblems, l, head - st[l]!);
    const mod = IS_MAC ? '⌘' : 'Ctrl+';
    const point = { x: e.clientX, y: e.clientY };
    setMenu({
      ...point,
      label: 'Editor',
      items: [
        { label: 'Go to definition', keys: 'F12', disabled: !smart, run: back(() => void goDefinition(head)) },
        { label: 'Peek definition', keys: 'Alt+F12', disabled: !smart, run: back(() => void peekDefinition(head)) },
        { label: 'Go to type definition', disabled: !smart, run: back(() => void goTypeDefinition(head)) },
        { label: 'Go to implementation', keys: `${mod}F12`, disabled: !smart, run: back(() => void goImplementation(head)) },
        { label: 'Find references', keys: 'Shift+F12', disabled: !smart, run: back(() => void findReferences(head)) },
        { label: 'Find callers', keys: IS_MAC ? '⇧⌥H' : 'Shift+Alt+H', disabled: !smart, run: back(() => void findCallers(head)) },
        { label: 'Go to symbol in project…', keys: `${mod}T`, disabled: !smart, run: back(() => setProjectSymbols(true)) },
        { action: 'rename', label: 'Rename symbol', keys: 'F2', disabled: !smart, run: back(startRename) },
        { label: 'Quick fix…', keys: `${mod}.`, disabled: !smart && !(onFix && problem), run: back(() => void quickFix(point)) },
        ...(onHistory ? [{ label: 'File history', run: back(() => onHistory()) }] : []),
        ...(onLocalHistory ? [{ label: 'Local history', run: back(() => onLocalHistory()) }] : []),
        { label: 'Edit with Mobius…', keys: `${mod}I`, separated: true, disabled: !canEdit, run: back(startInline) },
        { label: 'Format document', keys: IS_MAC ? '⇧⌥F' : 'Shift+Alt+F', disabled: !lsp?.canFormat, run: back(() => void format()) },
        { label: 'Format selection', keys: IS_MAC ? '⇧⌥F' : 'Shift+Alt+F', disabled: !lsp?.canFormat || primary.anchor === primary.head, run: back(() => void format(true)) },
        { label: 'Organize imports', keys: IS_MAC ? '⇧⌥O' : 'Shift+Alt+O', disabled: lsp?.status.kind !== 'server', run: back(() => void organize()) },
        { action: 'cut', keys: `${mod}X`, separated: true, run: back(() => document.execCommand('cut')) },
        { action: 'copy', keys: `${mod}C`, run: back(() => document.execCommand('copy')) },
        { action: 'paste', keys: `${mod}V`, run: back(() => void navigator.clipboard?.readText().then((t) => { if (t) apply(insertText(doc.current, t), 'paste'); }).catch(() => setNote('Paste with the keys here'))) },
        { label: 'Toggle comment', keys: `${mod}/`, separated: true, run: back(() => apply(editEach(doc.current, (sel, t) => toggleComment(t, selFrom(sel), selTo(sel), lang, extras?.comments ?? undefined)), 'comment')) },
      ],
    });
  };
  /** Options in the status line: the editor's switches in one list, in the words Settings has for them. */
  const openOptions = (e: ReactMouseEvent) => {
    const at = e.currentTarget.getBoundingClientRect();
    const mod = IS_MAC ? '⌘' : 'Ctrl+';
    const [larger, smaller] = [stepCodeFont(fontSize, 1), stepCodeFont(fontSize, -1)];
    setMenu({
      x: at.left,
      y: at.top,
      label: 'Editor options',
      items: [
        ...(lsp ? [{ label: 'Mobius suggests as you type', checked: lsp.suggestOn, run: back(() => { suggestTold.current = false; lsp.setSuggestOn(!lsp.suggestOn); }) }] : []),
        { label: 'Vim keys', checked: vimOn, run: back(() => setVimOn(!vimOn)) },
        ...(emmetMode ? [{ label: 'Emmet', checked: emmetOn, run: back(() => setEmmetOn(!emmetOn)) }] : []),
        { label: 'Fit pasted lines to the indent', checked: pasteFit, run: back(() => setPasteFit(!pasteFit)) },
        ...(lsp?.canFormat ? [{ label: 'Format on save', checked: lsp.formatOnSave, run: back(() => lsp.setFormatOnSave(!lsp.formatOnSave)) }] : []),
        ...(lsp?.status.kind === 'server' ? [{ label: 'Sort imports on save', checked: lsp.organizeOnSave, run: back(() => lsp.setOrganizeOnSave(!lsp.organizeOnSave)) }] : []),
        { label: 'Word wrap', keys: IS_MAC ? '⌥Z' : 'Alt+Z', checked: wrapOn, separated: true, run: back(() => setWrapOn(!wrapOn)) },
        { label: 'Minimap', checked: mapOn, run: back(() => setMapOn(!mapOn)) },
        ...(tracked && window.mobius.code?.blame ? [{ label: 'Line blame', checked: blameOn, run: back(() => setBlameOn(!blameOn)) }] : []),
        ...(smart ? [
          { label: 'Reference counts', checked: lensOn, run: back(() => setLensOn(!lensOn)) },
          { label: 'Type and parameter hints', checked: hintsOn, run: back(() => setHintsOn(!hintsOn)) },
          { label: 'Colors from the language server', checked: semanticOn, run: back(() => setSemanticOn(!semanticOn)) },
        ] : []),
        { label: `Larger text (${larger})`, keys: `${mod}=`, separated: true, disabled: larger === fontSize, run: back(() => setFontSize(larger)) },
        { label: `Smaller text (${smaller})`, keys: `${mod}-`, disabled: smaller === fontSize, run: back(() => setFontSize(smaller)) },
      ],
    });
  };
  return {
    back, openMenu, openOptions,
  };
}

export type WithTextMenus = WithLanguageActions & ReturnType<typeof textMenus>;

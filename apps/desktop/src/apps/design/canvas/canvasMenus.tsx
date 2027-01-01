/** The canvas's menu, and the styles it puts on what is chosen. */
import { useIn } from '../../../common/between/handing';
import { moveToPage, componentOf, setType, typeOf } from '../design-format';
import type { ContextMenuItem } from '../../../common/basics/ContextMenu';
import { findNode } from './parts';
import type { WithExportsAndComponents } from './exportsAndComponents';

export function canvasMenus(w: WithExportsAndComponents) {
  const {
    copied, pasteNodes, rulers, setRulers, showGrids, setShowGrids, selected, reactFile, fit, setFindOpen, shownFrames,
    exportAs, pages, page, zoomToSelection, one, setRenaming, picked, frameParcel, exportPng, copySvg, asReact, onOpenInCode, doc,
    insertCopy, setFrame, toggleLayout, change, duplicate, remove, copyPicked, at, copyLook, look, pasteLookPicked,
    selectMatching, pickedGroup, ungroupPicked, groupPicked, maskPicked, arrange, goToComponent, createComponent,
    detachCopy, onAskMobius, rebuildPicture, toggle,
  } = w;
  const menuItems = (): ContextMenuItem[] => {
    const paste: ContextMenuItem = { action: 'paste', keys: 'Ctrl+V', disabled: !copied.current, run: () => { if (copied.current) pasteNodes(copied.current, 16); } };
    const viewItems: ContextMenuItem[] = [
      { label: rulers ? 'Hide rulers' : 'Show rulers', keys: 'Shift+R', separated: true, run: () => setRulers((r) => !r) },
      { label: showGrids ? 'Hide layout grids' : 'Show layout grids', keys: 'Ctrl+Shift+4', run: () => setShowGrids((g) => !g) },
    ];
    if (selected.length === 0) return [paste, { label: 'Import React component…', run: () => reactFile.current?.click() }, ...viewItems, { label: 'Zoom to fit', keys: 'Shift+1', separated: true, run: fit }, { label: 'Find and replace…', run: () => setFindOpen(true) }, { label: 'Export page as PDF', separated: true, disabled: shownFrames.length === 0, run: () => void exportAs('pdf', shownFrames.map((f) => f.id), pages.find((p) => p.id === page)?.name) }];
    const zoomIn: ContextMenuItem = { label: 'Zoom to selection', keys: 'Shift+2', separated: true, run: zoomToSelection };
    const rename: ContextMenuItem = { action: 'rename', label: 'Rename…', keys: 'F2', disabled: !one, run: () => { if (one) setRenaming(one); } };
    if (picked.length === 0) {
      const useOne: ContextMenuItem = { label: 'Use in…', separated: true, disabled: !one, run: () => { const p = one && frameParcel(one); if (p) useIn([p]); } };
      const exportOne: ContextMenuItem = { label: 'Export as PNG', disabled: !one, run: () => { if (one) void exportPng(one, 'png'); } };
      const exportMore: ContextMenuItem[] = [
        { label: 'Export as JPG', disabled: !one, run: () => { if (one) void exportPng(one, 'jpeg'); } },
        { label: 'Export as WebP', disabled: !one, run: () => { if (one) void exportPng(one, 'webp'); } },
        { label: 'Export as SVG', disabled: !one, run: () => { if (one) void exportAs('svg', [one]); } },
        { label: selected.length > 1 ? 'Export as PDF (a page each)' : 'Export as PDF', run: () => void exportAs('pdf', selected) },
        { label: 'Copy as SVG', disabled: !one, run: () => { if (one) void copySvg(one); } },
        { label: 'Copy as React', separated: true, disabled: !one, run: () => { if (one) void asReact(one, 'copy'); } },
        { label: 'Open as React in Code', disabled: !one || !onOpenInCode, run: () => { if (one) void asReact(one, 'code'); } },
      ];
      const frame = one ? doc.frames.find((f) => f.id === one) : null;
      const asComponent: ContextMenuItem = frame?.component
        ? { label: 'Insert a copy', separated: true, disabled: !doc.frames.some((f) => !f.component), run: () => insertCopy(frame.id) }
        : { label: 'Make into component', separated: true, disabled: !frame, run: () => { if (frame) setFrame((f) => { f.component = true; }); } };
      const layout: ContextMenuItem = { label: frame?.layout ? 'Remove auto layout' : 'Add auto layout', keys: 'Shift+A', disabled: !frame, run: toggleLayout };
      const toPages: ContextMenuItem[] = pages.filter((p) => p.id !== page).map((p, i) => ({ label: `Move to ${p.name}`, separated: i === 0, run: () => change((d) => { for (const id of selected) moveToPage(d, id, p.id); }) }));
      return [paste, { action: 'duplicate', keys: 'Ctrl+D', run: duplicate }, rename, asComponent, layout, useOne, exportOne, ...exportMore, zoomIn, ...toPages, { action: 'delete', label: selected.length > 1 ? 'Delete frames' : 'Delete frame', keys: 'Delete', danger: true, separated: true, run: remove }];
    }
    const allHidden = picked.every((a) => a.node.hidden), allLocked = picked.every((a) => a.node.locked);
    return [
      { action: 'cut', keys: 'Ctrl+X', run: () => { if (copyPicked()) remove(); } },
      { action: 'copy', keys: 'Ctrl+C', run: () => void copyPicked() },
      paste,
      { action: 'duplicate', keys: 'Ctrl+D', run: duplicate },
      rename,
      { label: 'Copy properties', keys: 'Ctrl+Alt+C', separated: true, disabled: !one || at?.node?.type === 'instance', run: copyLook },
      { label: 'Paste properties', keys: 'Ctrl+Alt+V', disabled: !look.current, run: pasteLookPicked },
      { label: 'Select matching layers', keys: 'Ctrl+Alt+A', disabled: !one, run: selectMatching },
      pickedGroup(doc) ? { label: 'Ungroup', keys: 'Ctrl+Shift+G', separated: true, run: ungroupPicked } : { label: 'Group selection', keys: 'Ctrl+G', separated: true, run: groupPicked },
      { label: (() => { const g = pickedGroup(doc); return g && picked[0]!.frame.groups?.find((x) => x.id === g)?.layout; })() ? 'Remove auto layout' : 'Add auto layout', keys: 'Shift+A', run: toggleLayout },
      { label: (() => { const g = pickedGroup(doc); return g && picked[0]!.frame.groups?.find((x) => x.id === g)?.mask; })() ? 'Remove mask' : 'Use as mask', keys: 'Ctrl+Alt+M', disabled: picked.length < 2 && !pickedGroup(doc), run: maskPicked },
      { label: 'Bring to front', keys: 'Ctrl+Alt+]', separated: true, run: () => arrange('front') },
      { label: 'Send to back', keys: 'Ctrl+Alt+[', run: () => arrange('back') },
      one && at?.node?.type === 'instance'
        ? { label: 'Go to main component', separated: true, disabled: !componentOf(doc, at.node), run: () => goToComponent(one) }
        : { label: 'Create component', keys: 'Ctrl+Alt+K', separated: true, disabled: !picked.some((a) => a.node.type !== 'instance'), run: createComponent },
      ...(one && at?.node?.type === 'instance' ? [{ label: 'Detach', disabled: !componentOf(doc, at.node), run: () => detachCopy(one) }] : []),
      ...(one && at?.node?.type === 'image' && onAskMobius ? [{ label: 'Rebuild as layers with Mobius', separated: true, run: () => void rebuildPicture(one) }] : []),
      { label: allHidden ? 'Show' : 'Hide', keys: 'Ctrl+Shift+H', separated: true, run: () => toggle('hidden') },
      { label: allLocked ? 'Unlock' : 'Lock', keys: 'Ctrl+Shift+L', run: () => toggle('locked') },
      zoomIn,
      { action: 'delete', label: picked.length > 1 ? 'Delete layers' : 'Delete layer', keys: 'Delete', danger: true, separated: true, run: remove },
    ];
  };

  /** A colour style on the picked layers: the fill of a shape or a frame, the colour of text. */
  const applyStyle = (name: string) => change((d) => {
    for (const id of selected) {
      const hit = findNode(d, id);
      if (hit?.node) { if (hit.node.type === 'text') hit.node.color = `style:${name}`; else if (hit.node.type !== 'instance') hit.node.fill = `style:${name}`; }
      else if (hit) hit.frame.fill = `style:${name}`;
    }
  });
  /** A text style on the picked text layers. */
  const applyTextStyle = (name: string) => change((d) => { for (const id of selected) { const n = findNode(d, id)?.node; if (n?.type === 'text') n.textStyle = name; } });
  /** A text style deleted: text that used it keeps the type it had. */
  const deleteTextStyle = (name: string) => change((d) => {
    for (const f of d.frames) for (const n of f.children) if (n.textStyle === name) setType(n, d, typeOf(n, d));
    d.textStyles = (d.textStyles ?? []).filter((t) => t.name !== name);
    if (d.textStyles.length === 0) delete d.textStyles;
  });
  const components = doc.frames.filter((f) => f.component);
  const canPlace = doc.frames.some((f) => !f.component);
  return {
    menuItems, applyStyle, applyTextStyle, deleteTextStyle, components, canPlace,
  };
}

export type WithCanvasMenus = WithExportsAndComponents & ReturnType<typeof canvasMenus>;

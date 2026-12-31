/** The layers, as a tree. */
import type { ReactNode } from 'react';
import type { PanelSpec } from '../../../ui';
import { type DesignNode, type DesignGroup, type DesignFrame, groupChain, membersOf, addPage, pagesOf, deletePage } from '../design-format';
import { RenameField, findNode, LayerMark, Icon, ICON, CULL_FROM } from './parts';
import { PagesList } from './inspector';
import type { WithInspectorPanels } from './inspectorPanels';

export function layersTree(w: WithInspectorPanels) {
  const {
    isPicked, moving, renaming, setMoving, dropLayer, setRenaming, change, changed, pick, openMenu, doc, pictures,
    toggle, setSelected, selected, setMenu, pages, page, setPageId, shownFrames, add, listOpen, setFrameOpen, foot,
  } = w;
  /** A frame's layer list (or a group's), front-most first: layers alone, and each group with its layers and groups under it. */
  type LayerRowT = { kind: 'layer'; node: DesignNode } | { kind: 'group'; group: DesignGroup; nodes: DesignNode[]; rows: LayerRowT[] };
  const layerRows = (f: DesignFrame, gid?: string): LayerRowT[] => {
    const rows: LayerRowT[] = [];
    const seen = new Set<string>();
    for (const n of [...f.children].reverse()) {
      const chain = groupChain(f, n.group);
      const at = gid ? chain.indexOf(gid) : chain.length;
      if (at < 0) continue;
      if (at === 0) { rows.push({ kind: 'layer', node: n }); continue; }
      const top = chain[at - 1]!;
      if (seen.has(top)) continue;
      seen.add(top);
      rows.push({ kind: 'group', group: f.groups?.find((g) => g.id === top) ?? { id: top, name: 'Group' }, nodes: membersOf(f, top).reverse(), rows: layerRows(f, top) });
    }
    return rows;
  };
  const layerRow = (n: DesignNode) => (
    <li key={n.id} role="treeitem" aria-selected={isPicked(n.id)} data-drop={moving?.target === n.id ? moving.place : undefined}
                  draggable={renaming !== n.id} onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', n.name); setMoving({ id: n.id }); }} onDragEnd={() => setMoving(null)}
                  onDragOver={(e) => { if (!moving) return; e.preventDefault(); e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); const place = e.clientY < r.top + r.height / 2 ? 'above' : 'below'; if (moving.target !== n.id || moving.place !== place) setMoving({ id: moving.id, target: n.id, place }); }}
                  onDrop={(e) => { e.preventDefault(); e.stopPropagation(); dropLayer(); }}>
                  {renaming === n.id ? <RenameField name={n.name} onDone={(name) => { setRenaming(null); if (name && name !== n.name) change((d) => { const x = findNode(d, n.id)?.node; if (x) x.name = name; }); }} /> : (
                    <div className="design-layer-row" aria-current={isPicked(n.id) || undefined} data-hidden={n.hidden || undefined}>
                      <button type="button" className="design-layer" aria-current={isPicked(n.id) || undefined} data-changed={changed.has(n.id) || undefined} onClick={(e) => pick(n.id, e.shiftKey)} onDoubleClick={() => setRenaming(n.id)} onContextMenu={(e) => openMenu(e, n.id)}>
                        <LayerMark node={n} doc={doc} pictures={pictures} /><span className="design-layer-name">{n.name}</span>
                      </button>
                      <button type="button" className="design-layer-flag" data-on={n.locked || undefined} aria-label={`${n.locked ? 'Unlock' : 'Lock'} ${n.name}`} title={n.locked ? 'Unlock (Ctrl+Shift+L)' : 'Lock (Ctrl+Shift+L)'} onClick={() => toggle('locked', [n.id])}><Icon d={n.locked ? ICON.locked : ICON.unlocked} /></button>
                      <button type="button" className="design-layer-flag" data-on={n.hidden || undefined} aria-label={`${n.hidden ? 'Show' : 'Hide'} ${n.name}`} title={n.hidden ? 'Show (Ctrl+Shift+H)' : 'Hide (Ctrl+Shift+H)'} onClick={() => toggle('hidden', [n.id])}><Icon d={n.hidden ? ICON.hidden : ICON.shown} /></button>
                    </div>
                  )}
                </li>
  );
  const rowOf = (f: DesignFrame, row: LayerRowT): ReactNode => row.kind === 'layer' ? layerRow(row.node) : (
                <li key={row.group.id} role="treeitem" aria-selected={row.nodes.every((n) => isPicked(n.id))} aria-expanded>
                  {renaming === row.group.id ? <RenameField name={row.group.name} onDone={(name) => { setRenaming(null); if (name && name !== row.group.name) change((d) => { const g = d.frames.find((x) => x.id === f.id)?.groups?.find((x) => x.id === row.group.id); if (g) g.name = name.slice(0, 80); }); }} /> : (
                    <button type="button" className="design-layer" data-group aria-current={row.nodes.every((n) => isPicked(n.id)) || undefined} onClick={(e) => { const ids = row.nodes.map((n) => n.id); setSelected(e.shiftKey ? [...new Set([...selected, ...ids])] : ids); }} onDoubleClick={() => setRenaming(row.group.id)} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setSelected(row.nodes.map((n) => n.id)); setMenu({ x: e.clientX, y: e.clientY }); }}>
                      <span className="design-layer-kind" aria-hidden="true"><Icon d={ICON[row.group.op ?? (row.group.mask ? 'mask' : row.group.layout ? (row.group.layout.dir === 'row' ? 'stackRow' : 'stackColumn') : 'group')]} /></span><span className="design-layer-name">{row.group.name}</span>
                    </button>
                  )}
                  <ul role="group" className="design-layer-members">{row.rows.map((r) => rowOf(f, r))}</ul>
                </li>
  );
  // Layers (left, under the list of designs): the frames and their layers as a tree, as Figma and Sketch keep them.
  const layersPanel: PanelSpec = { id: 'layers', name: 'Layers', dock: 'left', ...(foot ? { over: '' } : { group: 'side', shown: true }), render: () => (
    <nav className="design-layers" aria-label="Layers">
      <PagesList pages={pages} page={page} onPick={setPageId} onAdd={() => { let made = ''; change((d) => { made = addPage(d); }); setPageId(made); }}
        onRename={(id, name) => change((d) => { const p = pagesOf(d).find((x) => x.id === id); if (!p) return; d.pages = pagesOf(d).map((x) => (x.id === id ? { ...x, name: name.slice(0, 80) } : x)); })}
        onDelete={(id) => { change((d) => { deletePage(d, id); }); if (id === page) setPageId(null); }} />
      {shownFrames.length === 0 && (
        <div className="design-layers-empty">
          <p>No frames yet.</p>
          <button type="button" className="btn" title="New frame (F)" onClick={() => add('frame')}>New frame</button>
        </div>
      )}
      <ul role="tree" aria-label="Frames and layers" aria-multiselectable>
        {shownFrames.map((f) => (
          <li key={f.id} role="treeitem" aria-selected={isPicked(f.id)} aria-expanded={listOpen(f)} data-drop={moving?.target === f.id || undefined} onDragOver={(e) => { if (!moving) return; e.preventDefault(); if (moving.target !== f.id) setMoving({ id: moving.id, target: f.id, place: 'above' }); }} onDrop={(e) => { e.preventDefault(); dropLayer(); }}>
            {renaming === f.id ? <RenameField name={f.name} onDone={(name) => { setRenaming(null); if (name && name !== f.name) change((d) => { const x = d.frames.find((y) => y.id === f.id); if (x) x.name = name; }); }} /> : (
              <button type="button" className="design-layer" data-frame aria-current={isPicked(f.id) || undefined} data-changed={changed.has(f.id) || undefined} onClick={(e) => pick(f.id, e.shiftKey)} onDoubleClick={() => setRenaming(f.id)} onContextMenu={(e) => openMenu(e, f.id)}>
                <span className="design-layer-kind" aria-hidden="true" data-component={f.component || undefined}><Icon d={f.component ? ICON.component : ICON.frame} /></span><span className="design-layer-name">{f.name}</span>
                {shownFrames.length > CULL_FROM && <span role="button" tabIndex={-1} className="design-layer-twist" aria-label={`${listOpen(f) ? 'Hide' : 'Show'} the layers of ${f.name}`} data-open={listOpen(f) || undefined} onClick={(e) => { e.stopPropagation(); setFrameOpen((o) => ({ ...o, [f.id]: !listOpen(f) })); }}><Icon d="M8 6l4 4-4 4" /></span>}
              </button>
            )}
            {listOpen(f) && (
              <ul role="group">
                {layerRows(f).map((row) => rowOf(f, row))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </nav>
  ) };
  return {
    layersPanel,
  };
}

export type WithLayersTree = WithInspectorPanels & ReturnType<typeof layersTree>;

/** The inspector. */
import { usedColors, styleFromColor } from '../design-used';
import { polyPoints } from '../design-shapes';
import { pageKey } from '../../../common/library/useNotes';
import { type PanelSpec, Checkbox } from '../../../ui';
import { renameMode, removeMode, colourIn, addMode, type DesignGroup, placedBy, addVariant, componentOf, bindProp, renameProp, pickVariant, variantsOf, swapVariant, setType, typeOf, type Fit, FITS, type Pin, type PinX, type PinY, type Transition } from '../design-format';
import { IMAGE_FORMATS } from '../design-export';
import { outlined, BOOL_OPS, BOOL_NAME } from '../design-path';
import { SitePanel } from '../DesignSite';
import { CommentList, commentAt } from '../design-comments';
import { SectionHead, Section, AlignBar, LayoutSection, StretchSection, Field, FillSection, EffectsSection, GridSection, BorderSection, VariantFields, FormatPick, CornerFields, ShapeFields, PropSection, CopySection, TypeFields, ColorField, InspectSection, ADDRESS, AddressField } from './inspector';
import { Icon, ICON, setShadows, KIND, RichTextFields, findNode } from './parts';
import { ChosenCard, chosenPrompt } from './ChosenCard';
import type { WithAssetsList } from './assetsList';

export function inspectorPanels(w: WithAssetsList) {
  const {
    siteOn, site, doc, pictures, trySite, change, setPart, setSelected, selected, tool, showResolved, setShowResolved,
    viewSize, setPan, zoom, setCommentOpen, newLook, part, saveTokens, shownFrames, picked, line, spread, pickedGroup,
    ungroupPicked, groupPicked, toggleLayout, boolPicked, createComponent, remove, one, at, setFrame, showGrids,
    setShowGrids, insertCopy, exportScale, setExportScale, exportFormat, setExportFormat, exportPng, exported, setNode,
    goToComponent, detachCopy, designs, textContrast, onAskMobius, rebuildPicture, pointsOf, setPointsOf, setNotice,
    exportLayerPng, addressFor, setAddressFor, arrange, foot, allSettings, setAllSettings, maskPicked, settled,
  } = w;
  /** The few settings that matter first, while the Desk is on and not every one was asked for. */
  const few = foot && !allSettings && one !== null && at !== null && at.node?.type !== 'instance';
  const inspector = () => (siteOn ? (
    <div className="design-inspector">
      <SitePanel state={site} doc={doc} urls={pictures} onTry={() => void trySite()}
        onWords={(words) => change((d) => { if (Object.keys(words).length) d.site = words; else delete d.site; })}
        onAlt={(src, alt) => change((d) => { for (const f of d.frames) for (const n of f.children) if (n.type === 'image' && n.src === src && !n.alt) n.alt = alt; })}
        onPick={(id) => { setPart('draw'); setSelected([id]); }} />
    </div>
  ) : (
    <div className="design-inspector">
          {selected.length === 0 && (
            <>
              {((doc.comments?.length ?? 0) > 0 || tool === 'comment') && (
                <section className="design-comments-panel" aria-label="Comments list">
                  <div className="design-panel-title">Comments</div>
                  <CommentList doc={doc} resolved={showResolved} onResolved={setShowResolved} onOpen={(id) => {
                    const c = doc.comments?.find((x) => x.id === id);
                    if (!c) return;
                    if (c.done) setShowResolved(true);
                    const w = commentAt(doc, c);
                    if (viewSize.w > 0) setPan({ x: Math.round(viewSize.w / 2 - w.x * zoom), y: Math.round(viewSize.h / 2 - w.y * zoom) });
                    setCommentOpen(id);
                  }} />
                </section>
              )}
              {newLook && part === 'prototype' && <p className="design-hint">Pick a layer, then set where it goes on a click under Prototype here.</p>}
              {newLook && part === 'handoff' && <p className="design-hint">Pick a frame to export it or take it into Code, or a layer to read its sizes and CSS.</p>}
              <section className="design-section" aria-label="Color styles list">
              <SectionHead title="Color styles" add={{ label: 'Add style', run: () => change((d) => { let n = d.styles.length + 1; while (d.styles.some((s) => s.name === `Color ${n}`)) n++; d.styles.push({ name: `Color ${n}`, color: '#5856d6' }); }) }} />
              {doc.styles.length === 0 && <p className="design-hint">None yet. A style is a named color layers can use, so changing it changes them all.</p>}
              {doc.modes && doc.modes.length > 1 && (
                <div className="design-modes" role="group" aria-label="Modes">
                  {doc.modes.map((m, mi) => (
                    <span key={m} className="design-mode">
                      <input aria-label={`Mode ${mi + 1} name`} defaultValue={m} maxLength={40} onBlur={(e) => { const to = e.target.value; if (to !== m) change((d) => { if (!renameMode(d, m, to)) e.target.value = m; }); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                      {mi > 0 && <button type="button" className="design-mode-remove" aria-label={`Remove ${m} mode`} title={`Remove ${m}: its colors go`} onClick={() => change((d) => { removeMode(d, m); })}><Icon d="M5 5l10 10M15 5L5 15" /></button>}
                    </span>
                  ))}
                </div>
              )}
              <ul className="design-styles" aria-label="Color styles" data-modes={doc.modes && doc.modes.length > 1 ? doc.modes.length : undefined}>
                {doc.styles.map((s, i) => (
                  <li key={i}>
                    {(doc.modes && doc.modes.length > 1 ? doc.modes : [null]).map((m, mi) => {
                      const c = m ? colourIn(s, doc, m) : s.color;
                      return <input key={m ?? 'one'} type="color" aria-label={m && mi > 0 ? `${s.name} color in ${m}` : `${s.name} color`} value={/^#[0-9a-f]{6}/i.test(c) ? c.slice(0, 7) : '#000000'}
                        onChange={(e) => { const v = e.target.value; change((d) => { const st = d.styles[i]!; if (!m || mi === 0) st.color = v; else st.modes = { ...st.modes, [m]: v }; }); }} />;
                    })}
                    <span>{s.name}</span>
                    <code>{s.color}</code>
                  </li>
                ))}
              </ul>
              <div className="design-quiets">
              {doc.modes && doc.modes.length > 1
                ? <button type="button" className="btn design-quiet" onClick={() => change((d) => { addMode(d); })}>Add mode</button>
                : doc.styles.length > 0 && <button type="button" className="btn design-quiet" title="Give each color style a second color, and frames a mode to show them in" onClick={() => change((d) => { addMode(d); })}>Add dark mode</button>}
              {(doc.styles.length > 0 || (doc.textStyles?.length ?? 0) > 0) && <button type="button" className="btn design-quiet" title="Save the color and text styles beside the design as CSS custom properties and design tokens (JSON), for code" onClick={() => void saveTokens()}>Export tokens</button>}
              </div>
              </section>
              {(() => {
                const used = usedColors(doc, shownFrames);
                if (used.length === 0) return null;
                return (
                  <Section title="Colors on this page">
                    <ul className="design-used" aria-label="Colors on this page">
                      {used.slice(0, 24).map((u) => (
                        <li key={u.color}>
                          <button type="button" className="design-used-color" title={`${u.style ?? u.color}: select what uses it`} aria-label={`Select the ${u.count === 1 ? 'layer' : `${u.count} layers`} in ${u.style ?? u.color}`} onClick={() => setSelected(u.ids)}>
                            <span className="design-used-swatch" style={{ background: u.color }} />
                            <span className="design-used-name">{u.style ?? u.color}</span>
                            <span className="design-used-count">{u.count}</span>
                          </button>
                          {!u.style && <button type="button" className="design-section-add" aria-label={`Make ${u.color} a style`} title="Make it a style: the layers in it follow the style from now on" onClick={() => change((d) => { styleFromColor(d, u.color); })}><Icon d="M10 5v10M5 10h10" /></button>}
                        </li>
                      ))}
                    </ul>
                  </Section>
                );
              })()}
            </>
          )}
          {selected.length > 1 && (
            <>
              <div className="design-panel-title" data-own-name>{picked.length > 0 ? `${picked.length} layers` : `${selected.length} frames`}</div>
              {picked.length > 1 && <AlignBar onAlign={line} onSpread={picked.length > 2 ? spread : undefined} />}
              {picked.length > 0 && (pickedGroup(doc)
                ? <button type="button" className="btn" title="Ungroup (Ctrl+Shift+G)" onClick={ungroupPicked}>Ungroup</button>
                : <button type="button" className="btn" title="Group selection (Ctrl+G)" onClick={groupPicked}>Group</button>)}
              {picked.length > 0 && (() => {
                const f = picked[0]!.frame, gid = pickedGroup(doc), g = gid ? f.groups?.find((x) => x.id === gid) : undefined;
                if (g?.op || picked.some((a) => a.frame !== f)) return null;
                const setGroup = (fn: (x: DesignGroup) => void) => change((d) => { const x = d.frames.find((y) => y.id === f.id)?.groups?.find((y) => y.id === gid); if (x) fn(x); });
                return (
                  <>
                    <LayoutSection layout={g?.layout} hint="lays these layers out in a box of their own, inside the frame"
                      onChange={(l) => { if (!l) setGroup((x) => { delete x.layout; }); else if (g?.box) setGroup((x) => { x.layout = l; }); else toggleLayout(); }} />
                    {g && placedBy(f, { group: g.id }) && <StretchSection stretch={g.stretch} onChange={(st) => setGroup((x) => { if (st) x.stretch = st; else delete x.stretch; })} />}
                  </>
                );
              })()}
              {picked.length > 1 && picked.every((a) => outlined(a.node.type) && a.frame.id === picked[0]!.frame.id) && (() => {
                const g = pickedGroup(doc);
                const now = g ? picked[0]!.frame.groups?.find((x) => x.id === g)?.op : undefined;
                return (
                  <Section title="Boolean">
                    <div className="design-align" role="group" aria-label="Boolean">
                      {BOOL_OPS.map((op) => <button key={op} type="button" aria-label={BOOL_NAME[op]} aria-pressed={now === op} title={`${BOOL_NAME[op]} (Ctrl+Alt+${op === 'exclude' ? 'X' : op[0]!.toUpperCase()})`} onClick={() => boolPicked(op)}><Icon d={ICON[op]} /></button>)}
                    </div>
                  </Section>
                );
              })()}
              {picked.some((a) => a.node.type !== 'instance') && <button type="button" className="btn" title="Create component (Ctrl+Alt+K)" onClick={createComponent}>Create component</button>}
              {foot && picked.length > 1 && <button type="button" className="btn" title="The back layer clips the others (Ctrl+Alt+M)" onClick={maskPicked}>Use as mask</button>}
              <button type="button" className="btn danger" onClick={remove}>{picked.length > 0 ? 'Delete layers' : 'Delete frames'}</button>
            </>
          )}
          {few && at && (
            <ChosenCard key={one} doc={doc} frame={at.frame} node={at.node} setNode={setNode} setFrame={setFrame} onSettled={settled} onType={(part, typing) => setNode((n) => setType(n, doc, part), typing)}
              onAll={() => setAllSettings(true)} onAddress={() => { setAddressFor(one); setAllSettings(true); }}
              onAsk={onAskMobius && ((words) => onAskMobius(words, chosenPrompt(words, at.frame, at.node), []))} />
          )}
          {!few && one && at && !at.node && (
            <>
              <div className="design-panel-title">Frame</div>
              <label className="design-text" data-row><span>Name</span><input aria-label="Name" value={at.frame.name} maxLength={80} onChange={(e) => setFrame((f) => { f.name = e.target.value; })} /></label>
              <Section title="Position">
                <div className="design-grid">
                  <Field label="X" value={at.frame.x} onChange={(v) => setFrame((f) => { f.x = v; })} />
                  <Field label="Y" value={at.frame.y} onChange={(v) => setFrame((f) => { f.y = v; })} />
                  <Field label="W" value={at.frame.w} min={1} onChange={(v) => setFrame((f) => { f.w = v; })} />
                  <Field label="H" value={at.frame.h} min={1} onChange={(v) => setFrame((f) => { f.h = v; })} />
                  <Field label="Radius" value={at.frame.radius} min={0} onChange={(v) => setFrame((f) => { f.radius = v; })} wide />
                </div>
                <div className="design-presets" role="group" aria-label="Size">
                  {[['iPhone', 393, 852], ['iPad', 820, 1180], ['Mac', 1440, 900], ['Square', 1080, 1080]].map(([label, w, h]) => (
                    <button key={label} type="button" aria-pressed={at.frame.w === w && at.frame.h === h} onClick={() => setFrame((f) => { f.w = w as number; f.h = h as number; })}>{label}</button>
                  ))}
                </div>
              </Section>
              {doc.modes && doc.modes.length > 1 && (
                <label className="design-text"><span>Mode</span>
                  <select aria-label="Mode" value={at.frame.mode ?? doc.modes[0]} onChange={(e) => setFrame((f) => { if (e.target.value === doc.modes![0]) delete f.mode; else f.mode = e.target.value; })}>
                    {doc.modes.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </label>
              )}
              <FillSection fill={at.frame.fill} gradient={at.frame.gradient} doc={doc} onFill={(c) => setFrame((f) => { f.fill = c; })} onGradient={(g) => setFrame((f) => { if (g) f.gradient = g; else delete f.gradient; })} />
              <EffectsSection item={at.frame} doc={doc} onShadows={(list) => setFrame((f) => setShadows(f, list))} />
              <LayoutSection layout={at.frame.layout} onChange={(l) => setFrame((f) => { if (l) f.layout = l; else delete f.layout; })} />
              <Section title="Present">
                <Checkbox label="Goes on by itself" checked={at.frame.after !== undefined} onChange={(on) => setFrame((f) => { const to = doc.frames.find((x) => !x.component && x.id !== f.id); if (on && to) f.after = { ms: 2000, to: to.id }; else delete f.after; })} />
                {at.frame.after && (
                  <div className="design-grid">
                    <Field label="After ms" value={at.frame.after.ms} min={0} onChange={(v) => setFrame((f) => { if (f.after) f.after.ms = Math.min(600_000, Math.round(v)); })} />
                    <label className="design-field"><span>To</span>
                      <select aria-label="Goes on to" value={at.frame.after.to} onChange={(e) => setFrame((f) => { if (f.after) f.after.to = e.target.value; })}>
                        {doc.frames.filter((f) => !f.component && f.id !== at.frame.id).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                      </select>
                    </label>
                  </div>
                )}
                <Checkbox label="Scrolls in a shorter screen" checked={at.frame.screen !== undefined} onChange={(on) => setFrame((f) => { if (on) f.screen = Math.min(f.h, 852); else delete f.screen; })} />
                {at.frame.screen !== undefined && <div className="design-grid"><Field label="Screen" value={at.frame.screen} min={1} onChange={(v) => setFrame((f) => { f.screen = Math.max(1, v); })} /></div>}
              </Section>
              <GridSection grids={at.frame.grids ?? []} shown={showGrids} onShow={() => setShowGrids(true)} onChange={(list) => setFrame((f) => { if (list.length) f.grids = list; else delete f.grids; })} />
              <BorderSection item={at.frame} doc={doc} onChange={(stroke, width) => setFrame((f) => { f.stroke = stroke; f.strokeWidth = width; })} />
              <Section title="Component">
                {at.frame.component ? (
                  <>
                    <p className="design-hint">{(() => { const n = doc.frames.reduce((k, f) => k + f.children.filter((c) => c.type === 'instance' && c.of === at.frame.id).length, 0); return n === 0 ? 'No copies yet. Changes here show in every copy.' : n === 1 ? 'One copy. Changes here show in it too.' : `${n} copies. Changes here show in all of them.`; })()}</p>
                    <div className="design-row">
                      <button type="button" className="btn" disabled={!doc.frames.some((f) => !f.component)} onClick={() => insertCopy(at.frame.id)}>Insert a copy</button>
                      <button type="button" className="btn" onClick={() => setFrame((f) => { delete f.component; delete f.variant; })}>Not a component</button>
                    </div>
                    <VariantFields frame={at.frame} doc={doc} onChange={(fn) => change((d) => { const f = d.frames.find((x) => x.id === at.frame.id); if (f) fn(f, d); })}
                      onAdd={() => { let made: string | null = null; change((d) => { made = addVariant(d, at.frame.id); }); if (made) setSelected([made]); }} />
                  </>
                ) : <button type="button" className="btn" onClick={() => setFrame((f) => { f.component = true; })}>Make into component</button>}
              </Section>
              <Section title="Export">
                <div className="design-export">
                  <div className="design-segment" role="radiogroup" aria-label="Export size">
                    {[1, 2, 3].map((x) => <button key={x} type="button" role="radio" aria-checked={exportScale === x} onClick={() => setExportScale(x)}>{x}×</button>)}
                  </div>
                  <FormatPick value={exportFormat} onChange={setExportFormat} />
                  <button type="button" className="btn" onClick={() => void exportPng(at.frame.id)}>Export {IMAGE_FORMATS.find((f) => f.id === exportFormat)!.label}</button>
                </div>
                {exported?.frame === at.frame.id && <p className="design-hint" role="status" data-bad={exported.bad || undefined}>{exported.text}</p>}
              </Section>
              <button type="button" className="btn danger" onClick={remove}>Delete frame</button>
            </>
          )}
          {!few && one && at?.node && (
            <>
              <div className="design-panel-title">{at.node.type === 'instance' ? `Copy of ${componentOf(doc, at.node)?.name ?? 'a missing component'}` : at.node.shape ? (at.node.shape.inner !== undefined ? 'Star' : 'Polygon') : KIND[at.node.type]}</div>
              <AlignBar onAlign={line} />
              <label className="design-text" data-row><span>Name</span><input aria-label="Name" value={at.node.name} maxLength={80} onChange={(e) => setNode((n) => { n.name = e.target.value; })} /></label>
              <Section title="Position">
                <div className="design-grid">
                  <Field label="X" value={at.node.x} onChange={(v) => setNode((n) => { n.x = v; })} />
                  <Field label="Y" value={at.node.y} onChange={(v) => setNode((n) => { n.y = v; })} />
                  <Field label="W" value={at.node.w} min={1} onChange={(v) => setNode((n) => { n.w = v; })} />
                  <Field label="H" value={at.node.h} min={1} onChange={(v) => setNode((n) => { n.h = v; })} />
                  {(at.node.type === 'image' || (at.node.type === 'rect' && !at.node.corners)) && <Field label="Radius" value={at.node.radius} min={0} onChange={(v) => setNode((n) => { n.radius = v; })} />}
                  <Field label="Opacity" value={Math.round(at.node.opacity * 100)} min={0} onChange={(v) => setNode((n) => { n.opacity = Math.min(100, v) / 100; })} />
                  <Field label="Rotation" value={at.node.rotate ?? 0} onChange={(v) => setNode((n) => { const r = Math.round(((((v % 360) + 540) % 360) - 180) * 100) / 100; if (r) n.rotate = r; else delete n.rotate; })} />
                </div>
                {at.node.type === 'rect' && <CornerFields node={at.node} onCorners={(c) => setNode((n) => { if (c) { n.corners = c; n.radius = c[0]; } else { if (n.corners) n.radius = Math.max(...n.corners); delete n.corners; } })} />}
                {at.node.type === 'path' && at.node.shape && <ShapeFields shape={at.node.shape} onShape={(sh) => setNode((n) => { n.shape = sh; n.points = polyPoints(sh); })} />}
              </Section>
              {at.frame.component && <PropSection node={at.node} main={at.frame} onBind={(kind, name) => change((d) => { bindProp(d, at.frame.id, at.node!.id, kind, name); })} onRename={(from, to) => change((d) => renameProp(d, at.frame.id, from, to))} />}
              {at.node.type === 'instance' && <CopySection copy={at.node} main={componentOf(doc, at.node)} doc={doc} onVariant={(prop, value) => setNode((n) => { const from = componentOf(doc, n); if (!from) return; const to = pickVariant(variantsOf(doc, from), from, prop, value); if (to && to.id !== from.id) swapVariant(n, from, to); })} onOverride={(id, o) => setNode((n) => { const next = { ...(n.overrides ?? {}) }; if (o) next[id] = { ...next[id], ...o }; else delete next[id]; n.overrides = next; })} onProp={(name, value) => setNode((n) => { const next = { ...(n.props ?? {}) }; if (value === null) delete next[name]; else next[name] = value; if (Object.keys(next).length) n.props = next; else delete n.props; })} onReset={() => setNode((n) => { n.overrides = {}; delete n.props; })} onGo={() => goToComponent(at.node!.id)} onDetach={() => detachCopy(at.node!.id)} />}
              {at.node.type === 'text' && (
                <Section title="Text">
                  <RichTextFields key={`${pageKey(designs.page)}:${at.node.id}`} node={at.node} doc={doc} onText={(text) => setNode((n) => { n.text = text; })} onRuns={(runs) => setNode((n) => { if (runs.length) n.runs = runs; else delete n.runs; })} />
                  <div className="design-segment" role="radiogroup" aria-label="Text box">
                    {([['width', 'Auto width', 'The box is as wide as its longest line'], ['height', 'Auto height', 'The box keeps its width and grows down with its lines'], [undefined, 'Fixed', 'The box keeps the size you give it']] as const).map(([v, label, hint]) => (
                      <button key={label} type="button" role="radio" title={hint} aria-checked={at.node!.autoSize === v} onClick={() => setNode((n) => { if (v) n.autoSize = v; else delete n.autoSize; })}>{label}</button>
                    ))}
                  </div>
                  <TypeFields node={at.node} doc={doc} onType={(part) => setNode((n) => setType(n, doc, part))} onNode={setNode}
                    onStyle={(name) => setNode((n) => { if (name) n.textStyle = name; else { const t = typeOf(n, doc); delete n.textStyle; setType(n, doc, t); } })}
                    onNewStyle={() => { const t = typeOf(at.node!, doc); let k = (doc.textStyles?.length ?? 0) + 1; while (doc.textStyles?.some((x) => x.name === `Text ${k}`)) k++; const name = `Text ${k}`; change((d) => { d.textStyles = [...(d.textStyles ?? []), { name, ...t }]; const n = findNode(d, one)?.node; if (n) n.textStyle = name; }); }} />
                  <ColorField label="Color" value={at.node.color} doc={doc} onChange={(c) => setNode((n) => { n.color = c; })} />
                  {textContrast !== null && <p className="design-hint" data-bad={textContrast < 4.5 || undefined}>Contrast with the frame {textContrast}:1 · {textContrast >= 4.5 ? 'passes AA' : 'below AA (4.5:1)'}</p>}
                </Section>
              )}
              {at.node.type !== 'instance' && at.node.type !== 'image' && at.node.type !== 'line' && (at.node.type === 'text'
                ? <Section title="Fill"><ColorField label="Fill" bare value={at.node.fill} doc={doc} onChange={(c) => setNode((n) => { n.fill = c; })} /></Section>
                : <FillSection fill={at.node.fill} gradient={at.node.gradient} doc={doc} onFill={(c) => setNode((n) => { n.fill = c; })} onGradient={(g) => setNode((n) => { if (g) n.gradient = g; else delete n.gradient; })}
                    fills={at.node.fills ?? []} onFills={(list) => setNode((n) => { if (list.length) n.fills = list; else delete n.fills; })} />)}
              {at.node.type === 'image' && (
                <Section title="Picture">
                  {onAskMobius && <button type="button" className="btn" title="Mobius looks at the picture (a screenshot) and rebuilds it as layers you can change, over it" onClick={() => void rebuildPicture(at.node!.id)}>Rebuild as layers</button>}
                  <label className="design-text"><span>Fit</span>
                    <select aria-label="Fit" value={at.node.fit ?? 'cover'} onChange={(e) => setNode((n) => { if (e.target.value === 'cover') delete n.fit; else n.fit = e.target.value as Fit; })}>
                      {FITS.map((f) => <option key={f} value={f}>{({ cover: 'Fill, cropped', contain: 'Fit, all of it', stretch: 'Stretch' } as const)[f]}</option>)}
                    </select>
                  </label>
                </Section>
              )}
              {at.node.type === 'path' && (
                <Section title="Path">
                  <Checkbox label="Closed" checked={at.node.closed === true} onChange={(on) => setNode((n) => { if (on) n.closed = true; else delete n.closed; })} />
                  <button type="button" className="btn" aria-pressed={pointsOf === at.node.id} title="Move its points and handles (Enter)" onClick={() => setPointsOf(pointsOf === at.node!.id ? null : at.node!.id)}>{pointsOf === at.node.id ? 'Done' : 'Edit points'}</button>
                </Section>
              )}
              <EffectsSection item={at.node} doc={doc} onShadows={(list) => setNode((n) => setShadows(n, list))} onBlur={(b) => setNode((n) => { if (b > 0) n.blur = b; else delete n.blur; })}
                onBlend={(b) => setNode((n) => { if (b) n.blend = b; else delete n.blend; })}
                onBackdrop={at.node.type === 'rect' || at.node.type === 'ellipse' || at.node.type === 'path' ? (px) => setNode((n) => { if (px > 0) n.backdrop = px; else delete n.backdrop; }) : undefined} />
              <InspectSection doc={doc} frame={at.frame} node={at.node} onNotice={setNotice} />
              <Section title="Export">
                <div className="design-export">
                  <div className="design-segment" role="radiogroup" aria-label="Export size">
                    {[1, 2, 3].map((x) => <button key={x} type="button" role="radio" aria-checked={exportScale === x} onClick={() => setExportScale(x)}>{x}×</button>)}
                  </div>
                  <FormatPick value={exportFormat} onChange={setExportFormat} />
                  <button type="button" className="btn" onClick={() => void exportLayerPng(at.frame.id, at.node!.id)}>Export {IMAGE_FORMATS.find((f) => f.id === exportFormat)!.label}</button>
                </div>
                {exported?.frame === at.node.id && <p className="design-hint" role="status" data-bad={exported.bad || undefined}>{exported.text}</p>}
              </Section>
              {at.node.type !== 'text' && at.node.type !== 'instance' && <BorderSection item={at.node} doc={doc} onChange={(stroke, width) => setNode((n) => { n.stroke = stroke; n.strokeWidth = width; })}
                line={at.node.type === 'line' ? { ends: at.node.ends ?? 'none', dash: at.node.dash === true, onEnds: (ends) => setNode((n) => { if (ends === 'none') delete n.ends; else n.ends = ends; }), onDash: (dash) => setNode((n) => { if (dash) n.dash = true; else delete n.dash; }) } : undefined} />}
              {placedBy(at.frame, { node: at.node }) && <StretchSection stretch={at.node.stretch} onChange={(st) => setNode((n) => { if (st) n.stretch = st; else delete n.stretch; })}
                layer={{ node: at.node, onLimits: (l) => setNode((n) => { if (l) n.limits = l; else delete n.limits; }), onAbsolute: (on) => setNode((n) => { if (on) { n.absolute = true; delete n.stretch; } else delete n.absolute; }) }} />}
              {!at.frame.layout && !placedBy(at.frame, { node: at.node }) && (
                <Section title="Constraints">
                  <div className="design-row">
                    <label className="design-text"><span>Horizontal</span>
                      <select aria-label="Horizontal constraint" value={at.node.pin?.x ?? 'left'} onChange={(e) => setNode((n) => { const pin: Pin = { ...n.pin, x: e.target.value as PinX }; if (pin.x === 'left') delete pin.x; if (pin.x || pin.y) n.pin = pin; else delete n.pin; })}>
                        {([['left', 'Left'], ['right', 'Right'], ['both', 'Left and right'], ['center', 'Center'], ['scale', 'Scale']] as const).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                    </label>
                    <label className="design-text"><span>Vertical</span>
                      <select aria-label="Vertical constraint" value={at.node.pin?.y ?? 'top'} onChange={(e) => setNode((n) => { const pin: Pin = { ...n.pin, y: e.target.value as PinY }; if (pin.y === 'top') delete pin.y; if (pin.x || pin.y) n.pin = pin; else delete n.pin; })}>
                        {([['top', 'Top'], ['bottom', 'Bottom'], ['both', 'Top and bottom'], ['center', 'Center'], ['scale', 'Scale']] as const).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                    </label>
                  </div>
                </Section>
              )}
              {at.node.type !== 'line' && (
                <Section title="Prototype">
                  <label className="design-text"><span>On click</span>
                    <select aria-label="On click" value={at.node.href !== undefined || addressFor === at.node.id ? ADDRESS : at.node.link ?? ''} onChange={(e) => { if (e.target.value === ADDRESS) { setAddressFor(at.node!.id); return; } setAddressFor(null); setNode((n) => { delete n.href; if (e.target.value) n.link = e.target.value; else { delete n.link; delete n.transition; delete n.overlay; delete n.trigger; } if (n.link === 'back') delete n.overlay; }); }}>
                      <option value="">Nothing</option>
                      <option value="back">Go back</option>
                      {doc.frames.filter((f) => !f.component && f.id !== at.frame.id).map((f) => <option key={f.id} value={f.id}>Go to {f.name}</option>)}
                      <option value={ADDRESS}>Open a web or email address</option>
                    </select>
                  </label>
                  {(at.node.href !== undefined || addressFor === at.node.id) && <AddressField key={at.node.id} value={at.node.href ?? ''} onSet={(href) => { setAddressFor(null); setNode((n) => { if (href) { n.href = href; delete n.link; delete n.transition; delete n.overlay; delete n.trigger; } else delete n.href; }); }} />}
                  {at.node.link && (
                    <label className="design-text"><span>Starts</span>
                      <select aria-label="Starts" value={at.node.trigger ?? 'click'} onChange={(e) => setNode((n) => { if (e.target.value === 'hover') n.trigger = 'hover'; else delete n.trigger; })}>
                        <option value="click">On click</option><option value="hover">On hover</option>
                      </select>
                    </label>
                  )}
                  {at.node.link && at.node.link !== 'back' && (
                    <>
                      <label className="design-text"><span>Comes in</span>
                        <select aria-label="Comes in" value={at.node.transition ?? 'dissolve'} onChange={(e) => setNode((n) => { if (e.target.value === 'dissolve') delete n.transition; else n.transition = e.target.value as Transition; })}>
                          <option value="dissolve">Fade</option><option value="instant">At once</option><option value="slide">Slide from the right</option><option value="slide-up">Slide up</option><option value="smart">Smart animate</option>
                        </select>
                      </label>
                      <Checkbox label="Open over this frame" checked={at.node.overlay === true} onChange={(on) => setNode((n) => { if (on) n.overlay = true; else delete n.overlay; })} />
                    </>
                  )}
                </Section>
              )}
              <Section title="Arrange">
                <div className="design-align design-arrange" role="group" aria-label="Arrange">
                  {([['front', 'Bring to front (Ctrl+Alt+])', ICON.front], [1, 'Bring forward (Ctrl+])', ICON.forward], [-1, 'Send backward (Ctrl+[)', ICON.backward], ['back', 'Send to back (Ctrl+Alt+[)', ICON.back]] as const).map(([by, label, d]) => (
                    <button key={String(by)} type="button" aria-label={label.replace(/ \(.*/, '')} title={label} onClick={() => arrange(by)}><Icon d={d} /></button>
                  ))}
                </div>
              </Section>
              {at.node.type !== 'instance' && <button type="button" className="btn" title="Create component (Ctrl+Alt+K)" onClick={createComponent}>Create component</button>}
              <button type="button" className="btn danger" onClick={remove}>Delete layer</button>
            </>
          )}
          {foot && one && at && at.node?.type !== 'instance' && <button type="button" className="btn design-quiet design-quick-all" aria-expanded={allSettings} onClick={() => setAllSettings(!allSettings)}>{allSettings ? 'Fewer settings' : 'All settings'}</button>}
    </div>
  ));
  // The inspector is a panel in the right dock, beside Mobius, as in the Music mock; it hides from the Panels menu. With
  // the Desk on it stands beside what is chosen instead (`beside`, in Design.tsx).
  const panels: PanelSpec[] = foot ? [] : [{ id: 'inspector', name: siteOn ? 'Website' : 'Inspector', dock: 'right', shown: true, keys: 'mod+alt+i', render: inspector }];
  /** What is chosen, for the card beside it; null for nothing. */
  const beside = siteOn ? 'Website' : one && at ? (at.node ?? at.frame).name : picked.length ? `${picked.length} layers` : selected.length ? `${selected.length} frames` : null;
  return {
    panels, inspector, beside,
  };
}

export type WithInspectorPanels = WithAssetsList & ReturnType<typeof inspectorPanels>;

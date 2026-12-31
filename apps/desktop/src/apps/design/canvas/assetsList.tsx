/** The Assets panel. */
import { type PanelSpec, Checkbox } from '../../../ui';
import { shared, outOfDate, takeUpdates, bringAllStyles } from '../design-library';
import { fontStack } from '../design-format';
import { Icon } from './parts';
import type { WithCanvasMenus } from './canvasMenus';

export function assetsList(w: WithCanvasMenus) {
  const {
    doc, change, libraries, canPlace, insertCopy, components, selected, applyStyle, picked, applyTextStyle,
    deleteTextStyle, site, onOpenFile, foot,
  } = w;
  // Assets (left dock, as in Figma): the design's components to place, and its colour styles to use on what is picked.
  const assets: PanelSpec = { id: 'assets', name: 'Assets', dock: 'left', ...(foot ? { over: '' } : { group: 'side', shown: false }), render: () => (
    <div className="design-assets">
      <Checkbox label="Share as a library" checked={doc.library === true} onChange={(on) => change((d) => { if (on) d.library = true; else delete d.library; })} />
      {libraries.length > 0 && <div className="design-panel-title">Libraries</div>}
      {libraries.map((lib) => {
        const { components: libComponents } = shared(lib.doc);
        const stale = outOfDate(doc, lib.doc, lib.path).length;
        return (
          <section key={lib.path} className="design-library" aria-label={`Library ${lib.title}`}>
            <div className="design-library-head">
              <span className="design-asset-name">{lib.title}</span>
              {stale > 0 && <button type="button" className="btn" title={`Take ${lib.title}'s changes into the components brought in from it`} onClick={() => change((d) => { takeUpdates(d, lib.doc, lib.path); })}>{stale === 1 ? 'Take 1 update' : `Take ${stale} updates`}</button>}
              <button type="button" className="btn" title={`Add ${lib.title}'s color and text styles to this design`} onClick={() => change((d) => { bringAllStyles(d, lib.doc); })}>Add styles</button>
            </div>
            {libComponents.length > 0 && (
              <ul className="design-asset-list" aria-label={`${lib.title} components`}>
                {libComponents.map((c) => (
                  <li key={c.id}>
                    <button type="button" className="design-asset" disabled={!canPlace} title={canPlace ? `Place a copy of ${c.name} from ${lib.title}` : 'Make a frame first'} aria-label={`Place ${c.name} from ${lib.title}`} onClick={() => insertCopy(c.id, lib)}>
                      <span className="design-asset-name">{c.name}</span>
                      <span className="design-asset-size">{c.w} × {c.h}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
      <div className="design-panel-title">Components</div>
      {components.length === 0
        ? <p className="design-hint">None yet. Pick layers and choose Create component to reuse them.</p>
        : (
          <ul className="design-asset-list" aria-label="Components">
            {components.map((c) => (
              <li key={c.id}>
                <button type="button" className="design-asset" disabled={!canPlace} title={canPlace ? `Place a copy of ${c.name}` : 'Make a frame first'} aria-label={`Place ${c.name}`} onClick={() => insertCopy(c.id)}>
                  <span className="design-asset-name">{c.name}</span>
                  <span className="design-asset-size">{c.w} × {c.h}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      <div className="design-panel-title">Color styles</div>
      {doc.styles.length === 0
        ? <p className="design-hint">None yet. Add one in the Inspector with nothing picked.</p>
        : (
          <ul className="design-asset-list" aria-label="Color styles">
            {doc.styles.map((st) => (
              <li key={st.name}>
                <button type="button" className="design-asset" disabled={selected.length === 0} title={selected.length ? `Use ${st.name} on what is picked` : 'Pick a layer or frame first'} aria-label={`Use ${st.name}`} onClick={() => applyStyle(st.name)}>
                  <span className="design-asset-swatch" style={{ background: st.color }} aria-hidden="true" />
                  <span className="design-asset-name">{st.name}</span>
                  <code className="design-asset-size">{st.color}</code>
                </button>
              </li>
            ))}
          </ul>
        )}
      <div className="design-panel-title">Text styles</div>
      {!doc.textStyles?.length
        ? <p className="design-hint">None yet. Pick a text layer and choose + beside Style to make one from its type.</p>
        : (
          <ul className="design-asset-list" aria-label="Text styles">
            {doc.textStyles.map((ts) => (
              <li key={ts.name} className="design-asset-row">
                <button type="button" className="design-asset" disabled={!picked.some((a) => a.node.type === 'text')} title={picked.some((a) => a.node.type === 'text') ? `Use ${ts.name} on the picked text` : 'Pick a text layer first'} aria-label={`Use ${ts.name}`} onClick={() => applyTextStyle(ts.name)}>
                  <span className="design-asset-name" style={{ fontFamily: fontStack(ts.font), fontWeight: ts.weight }}>{ts.name}</span>
                  <span className="design-asset-size">{ts.font} · {ts.size}</span>
                </button>
                <button type="button" className="design-layer-flag" aria-label={`Delete ${ts.name}`} title="Delete the style: text using it keeps its type" onClick={() => deleteTextStyle(ts.name)}><Icon d="M5 5l10 10M15 5 5 15" /></button>
              </li>
            ))}
          </ul>
        )}
    </div>
  ) };
  const trySite = async () => {
    const folder = await site.save();
    if (folder) onOpenFile?.(`${folder}/index.html`);
  };
  return {
    assets, trySite,
  };
}

export type WithAssetsList = WithCanvasMenus & ReturnType<typeof assetsList>;

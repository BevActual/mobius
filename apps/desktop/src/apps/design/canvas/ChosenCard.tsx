/**
 * The settings of the chosen thing that matter first, in the card beside it while the Desk is on
 * (docs/design/apps-and-the-desk.md, The tools inside): its color, corners, height, what a press on it does and its
 * shadow, then a word to Mobius. All settings shows everything the inspector has, and is remembered.
 */
import { useRef, useState, type ReactNode } from 'react';
import { Slider } from '../../../ui/Slider';
import { FONTS, fontStack, resolveColor, shadowsOf, typeOf, type DesignDoc, type DesignFrame, type DesignNode, type Shadow } from '../design-format';
import { setShadows } from './parts';
import { WEIGHTS } from './inspector';

const ALL_KEY = 'mobius.design.allSettings';

/** Whether the card shows every setting, kept on this device. */
export function useAllSettings(): [boolean, (on: boolean) => void] {
  const [all, setAll] = useState(() => { try { return window.localStorage.getItem(ALL_KEY) === '1'; } catch { return false; } });
  return [all, (on) => { setAll(on); try { if (on) window.localStorage.setItem(ALL_KEY, '1'); else window.localStorage.removeItem(ALL_KEY); } catch { /* Not kept. */ } }];
}

/** The top of a slider for something `now` big: room to double it, and at least 100. */
export const sliderTop = (now: number): number => { const room = Math.max(100, now * 2), step = room > 1000 ? 100 : room > 200 ? 50 : 20; return Math.ceil(room / step) * step; };

/** What corners of `radius` are called on a box whose shorter side is `short`. */
export const cornerWords = (radius: number, short: number): string => (radius <= 0 ? 'Square' : radius >= short / 2 ? 'Round' : String(Math.round(radius)));

const SHADOWS: readonly { id: string; label: string; list: Shadow[] }[] = [
  { id: 'none', label: 'None', list: [] },
  { id: 'soft', label: 'Soft', list: [{ x: 0, y: 4, blur: 12, spread: 0, color: '#00000040' }] },
  { id: 'deep', label: 'Deep', list: [{ x: 0, y: 12, blur: 32, spread: 0, color: '#0000004d' }] },
];
const sameShadow = (a: readonly Shadow[], b: readonly Shadow[]) => a.length === b.length && a.every((s, i) => { const t = b[i]!; return s.x === t.x && s.y === t.y && s.blur === t.blur && s.spread === t.spread && s.color === t.color && !s.inner === !t.inner; });
/** Which of the ready shadows an item has; 'own' for any other. */
export const shadowKind = (list: readonly Shadow[]): string => SHADOWS.find((s) => sameShadow(s.list, list))?.id ?? 'own';

/** The sizes a frame is often made in. */
export const FRAME_SIZES: readonly { name: string; w: number; h: number }[] = [
  { name: 'iPhone', w: 393, h: 852 }, { name: 'iPad', w: 820, h: 1180 }, { name: 'Mac', w: 1440, h: 900 }, { name: 'Slide', w: 1920, h: 1080 }, { name: 'Square', w: 1080, h: 1080 },
];

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <label className="design-quick-row"><span>{label}</span>{children}</label>;
}

function ColorRow({ what, value, doc, onChange, onSettled }: { what: string; value: string; doc: DesignDoc; onChange: (c: string) => void; onSettled: () => void }) {
  const shown = resolveColor(value, doc.styles), plain = /^#[0-9a-f]{6}/i.test(shown) ? shown.slice(0, 7) : '#000000';
  return (
    <div className="design-quick-color">
      <input type="color" aria-label={`${what} color`} data-none={value === 'transparent' || undefined} value={plain} onChange={(e) => onChange(e.target.value)} onBlur={onSettled} />
      <select aria-label={`${what} style`} value={value.startsWith('style:') ? value : ''} onChange={(e) => onChange(e.target.value || plain)}>
        <option value="">{value === 'transparent' ? 'None' : value.startsWith('style:') ? plain : value}</option>
        {doc.styles.map((s) => <option key={s.name} value={`style:${s.name}`}>{s.name}</option>)}
      </select>
      <span>{what}</span>
    </div>
  );
}

export interface ChosenCardProps {
  doc: DesignDoc;
  frame: DesignFrame;
  /** Null: the frame itself is chosen. */
  node: DesignNode | null;
  /** `typing` names one slide of a slider, which is one step of Undo; `onSettled` ends it. */
  setNode: (fn: (n: DesignNode) => void, typing?: string) => void;
  setFrame: (fn: (f: DesignFrame) => void, typing?: string) => void;
  onSettled: () => void;
  /** One of `FRAME_SIZES` for the frame. */
  onSize: (w: number, h: number) => void;
  /** One was picked from a list: the keyboard goes back to the canvas, so the next letter picks a tool. */
  onPicked: () => void;
  onType: (part: Partial<{ font: string; size: number; weight: number }>, typing?: string) => void;
  /** Opens every setting (a gradient's colors, corners one by one). */
  onAll: () => void;
  /** Asks for the address a press opens, among all the settings. */
  onAddress: () => void;
}

/** Keyed by what is chosen, so a slider keeps its range for as long as that is. */
export function ChosenCard({ doc, frame, node, setNode, setFrame, onSettled, onSize, onPicked, onType, onAll, onAddress }: ChosenCardProps) {
  const item = node ?? frame;
  const [top, setTop] = useState(() => ({ w: sliderTop(item.w), h: sliderTop(item.h) }));
  // Going through a closed list with the arrow keys keeps the keyboard there.
  const byKeys = useRef(false);
  const set = (fn: (x: DesignNode | DesignFrame) => void, typing?: string) => (node ? setNode(fn, typing) : setFrame(fn, typing));
  const type = node?.type === 'text' ? typeOf(node, doc) : null;
  const short = Math.min(item.w, item.h), shadow = shadowKind(shadowsOf(item));
  const line = node?.type === 'line', filled = !line && node?.type !== 'image' && node?.type !== 'instance' && !type;
  return (
    <div className="design-quick" onPointerDown={() => { byKeys.current = false; }} onKeyDown={() => { byKeys.current = true; }}
      onChange={(e) => { if (e.target instanceof HTMLSelectElement && !byKeys.current) onPicked(); }}>
      {type && node && <ColorRow what="Text" value={node.color} doc={doc} onSettled={onSettled} onChange={(c) => setNode((n) => { n.color = c; }, `color:${node.id}`)} />}
      {line && node && <ColorRow what="Stroke" value={node.stroke} doc={doc} onSettled={onSettled} onChange={(c) => setNode((n) => { n.stroke = c; }, `color:${node.id}`)} />}
      {filled && (item.gradient
        ? <button type="button" className="design-quick-row" onClick={onAll}><span>Fill</span><span className="design-quick-value">Gradient</span></button>
        : <ColorRow what="Fill" value={item.fill} doc={doc} onSettled={onSettled} onChange={(c) => set((x) => { x.fill = c; }, `color:${item.id}`)} />)}
      {type && node && <>
        <Row label="Font">
          <select aria-label="Font" value={type.font} onChange={(e) => onType({ font: e.target.value })}>
            {FONTS.map((f) => <option key={f} value={f} style={{ fontFamily: fontStack(f) }}>{f}</option>)}
            {!(FONTS as readonly string[]).includes(type.font) && <option value={type.font}>{type.font}</option>}
          </select>
        </Row>
        <Row label="Weight">
          <select aria-label="Weight" value={type.weight} onChange={(e) => onType({ weight: Number(e.target.value) })}>
            {WEIGHTS.map(([w, name]) => <option key={w} value={w}>{name}</option>)}
            {!WEIGHTS.some(([w]) => w === type.weight) && <option value={type.weight}>{type.weight}</option>}
          </select>
        </Row>
        <Slider label="Size" value={type.size} min={4} max={Math.max(120, type.size)} onChange={(v) => onType({ size: v }, `size:${node.id}`)} onCommit={onSettled} />
      </>}
      {(!node || node.type === 'rect' || node.type === 'image') && (node?.corners
        ? <button type="button" className="design-quick-row" onClick={onAll}><span>Corners</span><span className="design-quick-value">Each its own</span></button>
        : <Slider label="Corners" value={Math.min(item.radius, short / 2)} min={0} max={Math.max(1, Math.round(short / 2))} format={(v) => cornerWords(v, short)} onChange={(v) => set((x) => { x.radius = v; }, `radius:${item.id}`)} onCommit={onSettled} />)}
      {line && node && <Slider label="Width" value={node.strokeWidth} min={1} max={Math.max(24, node.strokeWidth)} onChange={(v) => setNode((n) => { n.strokeWidth = v; }, `stroke:${node.id}`)} onCommit={onSettled} />}
      {!node && (
        <Row label="Size">
          <select aria-label="Size" value={FRAME_SIZES.find((s) => s.w === frame.w && s.h === frame.h)?.name ?? ''} onChange={(e) => { const s = FRAME_SIZES.find((x) => x.name === e.target.value); if (s) { setTop({ w: sliderTop(s.w), h: sliderTop(s.h) }); onSize(s.w, s.h); } }}>
            {!FRAME_SIZES.some((s) => s.w === frame.w && s.h === frame.h) && <option value="">Its own</option>}
            {FRAME_SIZES.map((s) => <option key={s.name} value={s.name}>{s.name}, {s.w} × {s.h}</option>)}
          </select>
        </Row>
      )}
      {!type && !line && <Slider label="Width" value={item.w} min={1} max={Math.max(top.w, item.w)} onChange={(v) => set((x) => { x.w = v; }, `w:${item.id}`)} onCommit={onSettled} />}
      {!type && !line && <Slider label="Height" value={item.h} min={1} max={Math.max(top.h, item.h)} onChange={(v) => set((x) => { x.h = v; }, `h:${item.id}`)} onCommit={onSettled} />}
      {node && !line && (
        <Row label="When pressed">
          <select aria-label="When pressed" value={node.href !== undefined ? 'address' : node.link ?? ''} onChange={(e) => {
            const to = e.target.value;
            if (to === 'address') { onAddress(); return; }
            setNode((n) => { delete n.href; if (to) n.link = to; else { delete n.link; delete n.transition; delete n.overlay; delete n.trigger; } if (to === 'back') delete n.overlay; });
          }}>
            <option value="">Nothing</option>
            <option value="back">Goes back</option>
            {doc.frames.filter((f) => !f.component && f.id !== frame.id).map((f) => <option key={f.id} value={f.id}>Opens {f.name}</option>)}
            <option value="address">{node.href ? `Opens ${node.href}` : 'Opens an address…'}</option>
          </select>
        </Row>
      )}
      {!line && (
        <Row label="Shadow">
          <select aria-label="Shadow" value={shadow} onChange={(e) => { const s = SHADOWS.find((x) => x.id === e.target.value); if (s) set((x) => setShadows(x, structuredClone(s.list))); }}>
            {SHADOWS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            {shadow === 'own' && <option value="own">Its own</option>}
          </select>
        </Row>
      )}
    </div>
  );
}

/** What Mobius is asked about the chosen thing. */
export const chosenPrompt = (words: string, frame: DesignFrame, node: DesignNode | null): string => (node
  ? `Change the layer "${node.name}" (id ${node.id}) in the frame "${frame.name}" (id ${frame.id}) of this design: "${words}". Leave the other layers as they are unless the change needs them, and keep every id.`
  : `Change the frame "${frame.name}" (id ${frame.id}) of this design: "${words}". Leave the other frames as they are, and keep every id.`);

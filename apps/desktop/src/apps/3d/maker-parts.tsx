/** What the material maker's cards are made of: a slider or a choice for one number, and a color. */
import { Segmented, Slider } from '../../ui';
import type { Turn } from './scene-made';

export const length = (v: number) => (v < 0.01 ? `${Math.round(v * 10000) / 10} mm` : v < 1 ? `${Math.round(v * 1000) / 10} cm` : `${Math.round(v * 100) / 100} m`);
export const part = (v: number) => `${Math.round(v * 100)}%`;

export function Turned({ turn: t, value, onChange }: { turn: Turn; value: number; onChange: (v: number) => void }) {
  if (t.pick) return <div className="maker-pick"><span>{t.name}</span><Segmented<string> label={t.name} wide value={String(Math.round(value))} onChange={(v) => onChange(Number(v))} choices={t.pick.map((label, i) => ({ value: String(i), label }))} /></div>;
  return t.long ? <Slider label={t.name} value={value} min={t.from} max={t.to} step={Math.max(0.0001, t.usual / 200)} {...(t.from > 0 ? { scale: 'log' as const } : {})} reset={t.usual} format={length} onChange={onChange} />
    : <Slider label={t.name} value={value} min={t.from} max={t.to} step={0.01} reset={t.usual} format={(v) => part(v / t.to)} onChange={onChange} />;
}
export const Dye = ({ name, value, onChange }: { name: string; value: string; onChange: (v: string) => void }) => <label className="maker-dye" title={name}><input type="color" aria-label={name} value={value} onChange={(e) => onChange(e.target.value)} /></label>;

import { ValueRow } from '../../ui';
import { FOOT, roomsUnits } from './rooms-plan';

const r3 = (v: number) => Math.round(v * 1000) / 1000;
/** A size: feet when Rooms is set to feet and inches; the file keeps metres. */
export function Num({ label, value, onChange, step = 0.05, min = 0, max = 100, unit = 'm' }: { label: string; value: number; onChange: (v: number, live?: boolean) => void; step?: number; min?: number; max?: number; unit?: string }) {
  const feet = unit === 'm' && roomsUnits() === 'imperial';
  const k = feet ? 1 / FOOT : 1;
  return (
    <ValueRow label={label} value={feet ? Math.round(value * k * 100) / 100 : r3(value)} unit={feet ? 'ft' : unit} step={feet ? 0.1 : step} min={r3(min * k)} max={r3(max * k)}
      onChange={(n, live) => onChange(Math.min(max, Math.max(min, n / k)), live)} />
  );
}

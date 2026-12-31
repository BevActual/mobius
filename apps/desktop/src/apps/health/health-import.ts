/**
 * What other apps save, read into Health's own rows: Apple Health's export (a zip with one very long XML file), Cronometer's
 * CSVs, and the CSVs of Strong and Hevy. Nothing is sent anywhere. What is already there is not brought in twice.
 */
import { parseCsv } from '../money/money-format';
import type { FoodRow, Happened, NumberRow, SetRow, Tracked } from './health-format';
import { exerciseName } from './health-exercises';
import type { NutrientId } from './health-nutrients';

export interface Found { from: string; food: FoodRow[]; sets: SetRow[]; numbers: NumberRow[]; /** Numbers the record doesn't track yet. */ tracks: Tracked[]; /** One line on what was left out, or how two sources were settled. */ note?: string }
export type Read = Found | { problem: string };

const num = (s: string | undefined): number | undefined => { const t = (s ?? '').trim().replace(/(\d),(?=\d{3}\b)/g, '$1'); if (!t) return undefined; const n = Number(t); return Number.isFinite(n) ? n : undefined; };
const two = (n: number) => String(n).padStart(2, '0');
/** "2026-12-30 07:50:00", "2026-12-30", "12/30/2026", "30 Dec 2026, 18:05", "7:50 AM". */
export function when(date: string, time = ''): { date: string; time: string } | null {
  const s = `${date} ${time}`.trim();
  const iso = /(\d{4})-(\d\d?)-(\d\d?)/.exec(s), us = /\b(\d\d?)\/(\d\d?)\/(\d{4})\b/.exec(s), words = /\b(\d\d?) ([A-Za-z]{3})[a-z]* (\d{4})\b/.exec(s);
  const month = words ? 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(words[2]!.toLowerCase()) / 3 + 1 : 0;
  const d = iso ? `${iso[1]}-${two(Number(iso[2]))}-${two(Number(iso[3]))}` : us ? `${us[3]}-${two(Number(us[1]))}-${two(Number(us[2]))}` : month >= 1 ? `${words![3]}-${two(month)}-${two(Number(words![1]))}` : '';
  if (!d || Number.isNaN(Date.parse(d))) return null;
  const t = /\b(\d\d?):(\d\d)(?::\d\d)?\s*(am|pm)?/i.exec(s);
  const h = t ? (Number(t[1]) % (t[3] ? 12 : 24)) + (t[3]?.toLowerCase() === 'pm' ? 12 : 0) : 0;
  return { date: d, time: t ? `${two(h)}:${t[2]}` : '' };
}

interface Sheet { rows: string[][]; at: (row: readonly string[], ...names: string[]) => string; has: (...names: string[]) => boolean }
function sheet(text: string): Sheet {
  const first = text.slice(0, text.indexOf('\n') + 1 || undefined), sep = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const [head = [], ...rows] = parseCsv(text.replace(/^\uFEFF/, ''), sep);
  const where = new Map(head.map((h, i) => [h.trim().toLowerCase(), i]));
  return { rows, at: (row, ...names) => { for (const n of names) { const i = where.get(n.toLowerCase()); if (i !== undefined) return (row[i] ?? '').trim(); } return ''; }, has: (...names) => names.every((n) => where.has(n.toLowerCase())) };
}

/** Cronometer's column for each thing, and what its amount has to be multiplied by. */
const CRONOMETER: [string, NutrientId, number?][] = [
  ['Energy (kcal)', 'kcal'], ['Protein (g)', 'protein'], ['Carbs (g)', 'carbs'], ['Fat (g)', 'fat'], ['Fiber (g)', 'fiber'], ['Sugars (g)', 'sugar'], ['Saturated (g)', 'satfat'], ['Monounsaturated (g)', 'monofat'], ['Polyunsaturated (g)', 'polyfat'], ['Cholesterol (mg)', 'cholesterol'], ['Sodium (mg)', 'sodium'],
  ['Vitamin A (µg)', 'vita'], ['Vitamin C (mg)', 'vitc'], ['Vitamin D (IU)', 'vitd', 1 / 40], ['Vitamin D (µg)', 'vitd'], ['Vitamin E (mg)', 'vite'], ['Vitamin K (µg)', 'vitk'], ['B1 (Thiamine) (mg)', 'b1'], ['B2 (Riboflavin) (mg)', 'b2'], ['B3 (Niacin) (mg)', 'b3'], ['B5 (Pantothenic Acid) (mg)', 'b5'], ['B6 (Pyridoxine) (mg)', 'b6'], ['Folate (µg)', 'folate'], ['B12 (Cobalamin) (µg)', 'b12'], ['Choline (mg)', 'choline'],
  ['Calcium (mg)', 'calcium'], ['Iron (mg)', 'iron'], ['Magnesium (mg)', 'magnesium'], ['Phosphorus (mg)', 'phosphorus'], ['Potassium (mg)', 'potassium'], ['Zinc (mg)', 'zinc'], ['Copper (mg)', 'copper'], ['Manganese (mg)', 'manganese'], ['Selenium (µg)', 'selenium'], ['Water (g)', 'water'],
];
const nothing = (from: string): Found => ({ from, food: [], sets: [], numbers: [], tracks: [] });

function cronometerFood(s: Sheet): Found {
  const out = nothing('Cronometer'), groups = new Map<string, number>();
  for (const row of s.rows) {
    const at = when(s.at(row, 'Day', 'Date'), s.at(row, 'Time')), food = s.at(row, 'Food Name');
    if (!at || !food) continue;
    const said = s.at(row, 'Group'), meal = /^snack/i.test(said) ? 'Snack' : said || 'Snack';
    const group = `${at.date} ${meal} ${at.time}`, i = groups.get(group) ?? 0;
    groups.set(group, i + 1);
    const has: FoodRow['has'] = {};
    for (const [name, id, by = 1] of CRONOMETER) { const n = num(s.at(row, name, name.replace('µ', 'μ'))); if (n !== undefined && has[id] === undefined) has[id] = Number((n * by).toFixed(3)); }
    const amount = s.at(row, 'Amount'), grams = /^([\d.,]+)\s*g\b/.exec(amount);
    out.food.push({ id: `c${at.date.replaceAll('-', '')}${at.time.replace(':', '')}${meal.replace(/\W/g, '').toLowerCase()}-${i}`, date: at.date, time: at.time, meal, food, usda: '', grams: num(grams?.[1]) ?? 0, amount: grams ? '' : amount, about: false, waiting: null, photo: '', has });
  }
  return out;
}

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const BODY: [RegExp, Tracked][] = [[/^(body )?weight$/i, { id: 'weight', name: 'Weight', unit: 'lb' }], [/^sleep/i, { id: 'sleep', name: 'Sleep', unit: 'min' }], [/^steps$/i, { id: 'steps', name: 'Steps', unit: '' }], [/^(resting )?heart rate/i, { id: 'heart', name: 'Resting heart rate', unit: '' }], [/^blood pressure/i, { id: 'pressure', name: 'Blood pressure', unit: '', two: true }]];
function cronometerBody(s: Sheet): Found {
  const out = nothing('Cronometer'), tracks = new Map<string, Tracked>();
  for (const row of s.rows) {
    const at = when(s.at(row, 'Day', 'Date'), s.at(row, 'Time')), metric = s.at(row, 'Metric').replace(/\s*\(.*\)$/, ''), said = s.at(row, 'Amount');
    const [a, b] = said.split('/').map((x) => num(x));
    if (!at || !metric || a === undefined) continue;
    let unit = s.at(row, 'Unit').replace(/^lbs$/i, 'lb').replace(/^(bpm|mmHg)$/i, '');
    const known = BODY.find(([is]) => is.test(metric))?.[1];
    const hours = known?.id === 'sleep' && /^h/i.test(unit);
    if (known?.id === 'sleep') unit = 'min';
    const t: Tracked = known ? { ...known, ...(known.id === 'weight' ? { unit } : {}) } : { id: slug(metric), name: metric, unit, ...(b === undefined ? {} : { two: true }) };
    tracks.set(t.id, tracks.get(t.id) ?? t);
    out.numbers.push({ date: at.date, time: at.time, what: t.id, value: hours ? Math.round(a * 60) : a, ...(b === undefined ? {} : { second: b }), unit, from: 'Cronometer' });
  }
  return { ...out, tracks: [...tracks.values()] };
}
function cronometerExercise(s: Sheet): Found {
  const out = nothing('Cronometer');
  for (const row of s.rows) {
    const at = when(s.at(row, 'Day', 'Date'), s.at(row, 'Time')), name = s.at(row, 'Exercise'), minutes = num(s.at(row, 'Minutes'));
    if (at && name && minutes) out.sets.push({ date: at.date, start: at.time, minutes: Math.round(minutes), workout: exerciseName(name), exercise: exerciseName(name), set: '1', unit: '', seconds: Math.round(minutes * 60), far: '', note: '' });
  }
  return out;
}

/** "1h 5m", "52m", "01:05:00", "3120" (seconds). */
const spell = (s: string): number => { const c = /^(\d+):(\d\d)(?::\d\d)?$/.exec(s.trim()); if (c) return Number(c[1]) * 60 + Number(c[2]); const h = /(\d+)\s*h/.exec(s), m = /(\d+)\s*m/.exec(s); return h || m ? Number(h?.[1] ?? 0) * 60 + Number(m?.[1] ?? 0) : Math.round((num(s) ?? 0) / 60); };
const FAR: Record<string, string> = { miles: 'mi', mi: 'mi', km: 'km', kilometers: 'km', meters: 'm', m: 'm', yd: 'yd', yards: 'yd' };

function strong(s: Sheet, unit: string): Found {
  const out = nothing('Strong'), counts = new Map<string, number>();
  for (const row of s.rows) {
    const at = when(s.at(row, 'Date')), exercise = s.at(row, 'Exercise Name'), order = s.at(row, 'Set Order');
    // Strong writes its rest timers and notes as rows of their own.
    if (!at || !exercise || /rest|note/i.test(order)) continue;
    const k = `${at.date} ${at.time} ${exercise}`, warm = /^w/i.test(order), n = (counts.get(k) ?? 0) + (warm ? 0 : 1);
    counts.set(k, n);
    const weight = num(s.at(row, 'Weight', 'Weight (kg)', 'Weight (lbs)', 'Weight (lb)')), reps = num(s.at(row, 'Reps')), seconds = num(s.at(row, 'Seconds')), distance = num(s.at(row, 'Distance', 'Distance (meters)', 'Distance (km)'));
    if (!weight && !reps && !seconds && !distance) continue;
    const said = s.at(row, 'Weight Unit').toLowerCase(), u = said ? (said.startsWith('k') ? 'kg' : 'lb') : s.has('Weight (kg)') ? 'kg' : s.has('Weight (lbs)') || s.has('Weight (lb)') ? 'lb' : unit;
    out.sets.push({ date: at.date, start: at.time, minutes: spell(s.at(row, 'Duration', 'Workout Duration', 'Duration (sec)')), workout: s.at(row, 'Workout Name') || 'Workout', exercise: exerciseName(exercise), set: warm ? 'warm-up' : String(n), ...(weight ? { weight } : {}), unit: weight ? u : '', ...(reps ? { reps } : {}), ...(seconds ? { seconds } : {}), ...(distance ? { distance } : {}), far: distance ? (FAR[s.at(row, 'Distance Unit').toLowerCase()] ?? (s.has('Distance (meters)') ? 'm' : u === 'lb' ? 'mi' : 'km')) : '', note: s.at(row, 'Notes') });
  }
  if (!s.has('Weight Unit') && !s.has('Weight (kg)') && !s.has('Weight (lbs)') && out.sets.some((x) => x.weight)) out.note = `The file doesn’t say lb or kg, so its weights were taken as ${unit}.`;
  return out;
}
function hevy(s: Sheet): Found {
  const out = nothing('Hevy'), counts = new Map<string, number>(), kg = s.has('weight_kg'), km = s.has('distance_km');
  for (const row of s.rows) {
    const at = when(s.at(row, 'start_time')), end = when(s.at(row, 'end_time')), exercise = s.at(row, 'exercise_title');
    if (!at || !exercise) continue;
    const k = `${at.date} ${at.time} ${exercise}`, warm = /^warm/i.test(s.at(row, 'set_type')), n = (counts.get(k) ?? 0) + (warm ? 0 : 1);
    counts.set(k, n);
    const weight = num(s.at(row, 'weight_lbs', 'weight_kg')), reps = num(s.at(row, 'reps')), seconds = num(s.at(row, 'duration_seconds')), distance = num(s.at(row, 'distance_miles', 'distance_km'));
    if (!weight && !reps && !seconds && !distance) continue;
    const minutes = end ? Math.round((Date.parse(`${end.date}T${end.time}:00Z`) - Date.parse(`${at.date}T${at.time}:00Z`)) / 60_000) : 0;
    out.sets.push({ date: at.date, start: at.time, minutes: minutes > 0 && minutes < 1440 ? minutes : 0, workout: s.at(row, 'title') || 'Workout', exercise: exerciseName(exercise), set: warm ? 'warm-up' : String(n), ...(weight ? { weight } : {}), unit: weight ? (kg ? 'kg' : 'lb') : '', ...(reps ? { reps } : {}), ...(seconds ? { seconds } : {}), ...(distance ? { distance } : {}), far: distance ? (km ? 'km' : 'mi') : '', note: s.at(row, 'exercise_notes') });
  }
  return out;
}

/** A CSV from one of the apps Health knows, told by its columns. `unit` is what a weight without one is in. */
export function readCsv(text: string, unit: 'lb' | 'kg'): Read {
  const s = sheet(text);
  if (s.has('Food Name', 'Amount')) return cronometerFood(s);
  if (s.has('Metric', 'Amount')) return cronometerBody(s);
  if (s.has('Exercise', 'Minutes')) return cronometerExercise(s);
  if (s.has('Exercise Name', 'Set Order')) return strong(s, unit);
  if (s.has('exercise_title', 'start_time')) return hevy(s);
  if (s.has('Energy (kcal)')) return { problem: 'This is Cronometer’s daily summary, which has no foods in it. Export “Servings” instead.' };
  return { problem: 'Health doesn’t know this file. It reads Apple Health’s export, and the CSV files of Cronometer, Strong and Hevy.' };
}

// Apple Health

const ATTR = /([A-Za-z]+)="([^"]*)"/g;
const attrs = (tag: string): Record<string, string> => { const out: Record<string, string> = {}; for (const m of tag.matchAll(ATTR)) out[m[1]!] = m[2]!; return out; };
const plainText = (s: string) => s.replaceAll('&quot;', '"').replaceAll('&apos;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
const ms = (s: string | undefined) => Date.parse((s ?? '').replace(/^(\S+) (\S+) ([+-]\d\d)(\d\d)$/, '$1T$2$3:$4'));
/** Two devices that slept the same night are one night: the time any of them says, once. */
function covered(spans: [number, number][]): number {
  let end = -Infinity, total = 0;
  for (const [a, b] of spans.sort((x, y) => x[0] - y[0])) { if (b <= end) continue; total += b - Math.max(a, end); end = b; }
  return total;
}
/**
 * Reads the export a piece at a time: ten years of a watch are a few gigabytes. A phone and a watch both count the same
 * steps, so of a day's sources the one with the most is taken, not the sum of them.
 */
export class AppleHealth {
  private left = '';
  private readonly steps = new Map<string, Map<string, number>>();
  private readonly nights = new Map<string, [number, number][]>();
  private readonly weights: NumberRow[] = [];
  private readonly hearts = new Map<string, number>();
  private readonly pressures = new Map<string, { date: string; time: string; high?: number; low?: number }>();
  private readonly moved: SetRow[] = [];
  private workout: SetRow | null = null;
  private records = 0;

  take(piece: string): void {
    const text = this.left + piece;
    let at = 0;
    for (;;) {
      const open = text.indexOf('<', at);
      if (open < 0) { at = text.length; break; }
      const close = text.indexOf('>', open);
      if (close < 0) { at = open; break; }
      this.tag(text.slice(open, close));
      at = close + 1;
    }
    // Half a tag waits for the rest. A tag that never ends is not this file.
    this.left = text.length - at > 1_000_000 ? '' : text.slice(at);
  }
  private tag(tag: string): void {
    if (tag.startsWith('<Record ')) {
      const type = /type="([^"]+)"/.exec(tag)?.[1] ?? '';
      if (!/(StepCount|BodyMass|RestingHeartRate|SleepAnalysis|BloodPressureSystolic|BloodPressureDiastolic)$/.test(type)) return;
      const a = attrs(tag), start = a['startDate'] ?? '', date = start.slice(0, 10), value = Number(a['value']);
      if (!/^\d{4}-\d\d-\d\d$/.test(date)) return;
      this.records += 1;
      if (type.endsWith('SleepAnalysis')) {
        // "Asleep" and its stages; lying in bed or awake is not sleep. A night belongs to the day it ends.
        if (!/Asleep/.test(a['value'] ?? '')) return;
        const from = ms(start), to = ms(a['endDate']), day = (a['endDate'] ?? '').slice(0, 10);
        if (to > from) this.nights.set(day, [...(this.nights.get(day) ?? []), [from, to]]);
        return;
      }
      if (!Number.isFinite(value)) return;
      if (type.endsWith('StepCount')) { const by = this.steps.get(date) ?? new Map<string, number>(); by.set(a['sourceName'] ?? '', (by.get(a['sourceName'] ?? '') ?? 0) + value); this.steps.set(date, by); }
      else if (type.endsWith('BodyMass')) this.weights.push({ date, time: start.slice(11, 16), what: 'weight', value: Number(value.toFixed(1)), unit: a['unit'] === 'kg' ? 'kg' : 'lb', from: 'Apple Health' });
      else if (type.endsWith('RestingHeartRate')) this.hearts.set(date, Math.round(value));
      else { const p = this.pressures.get(start) ?? { date, time: start.slice(11, 16) }; if (type.endsWith('Systolic')) p.high = value; else p.low = value; this.pressures.set(start, p); }
    } else if (tag.startsWith('<Workout ')) {
      const a = attrs(tag), at = when((a['startDate'] ?? '').slice(0, 16)), minutes = Number(a['duration']) / (/^s/.test(a['durationUnit'] ?? '') ? 60 : /^h/.test(a['durationUnit'] ?? '') ? 1 / 60 : 1);
      if (!at || !(minutes > 0)) return;
      this.records += 1;
      const said = plainText((a['workoutActivityType'] ?? '').replace('HKWorkoutActivityType', '')).replace(/([a-z])([A-Z])/g, '$1 $2');
      const words = said ? said[0]! + said.slice(1).toLowerCase() : 'Workout', name = /strength/i.test(words) ? words : exerciseName(words), distance = num(a['totalDistance']);
      this.workout = { date: at.date, start: at.time, minutes: Math.round(minutes), workout: name, exercise: name, set: '1', unit: '', seconds: Math.round(minutes * 60), ...(distance ? { distance: Number(distance.toFixed(2)) } : {}), far: distance ? (a['totalDistanceUnit'] ?? 'mi') : '', note: '' };
      this.moved.push(this.workout);
      if (tag.endsWith('/')) this.workout = null;
    } else if (this.workout && tag.startsWith('<WorkoutStatistics ')) {
      const a = attrs(tag), distance = num(a['sum']);
      if (/Distance/.test(a['type'] ?? '') && distance && !this.workout.distance) { this.workout.distance = Number(distance.toFixed(2)); this.workout.far = a['unit'] ?? 'mi'; }
    } else if (tag === '</Workout') this.workout = null;
  }
  done(): Read {
    if (!this.records) return { problem: 'There was nothing in this file that Health reads. Export it again from Apple Health: your picture, Export All Health Data.' };
    const day = (what: string, date: string, value: number): NumberRow => ({ date, time: '', what, value, unit: what === 'sleep' ? 'min' : '', from: 'Apple Health' });
    // Several weigh-ins at the same minute are the scale and the app it came through.
    const weights = [...new Map(this.weights.map((w) => [`${w.date} ${w.time}`, w])).values()];
    const pressures = [...this.pressures.values()].filter((p) => p.high && p.low);
    const several = [...this.steps.values()].some((by) => by.size > 1);
    return {
      from: 'Apple Health', food: [], sets: this.moved,
      numbers: [...weights, ...[...this.steps].map(([d, by]) => day('steps', d, Math.round(Math.max(...by.values())))), ...[...this.nights].map(([d, spans]) => day('sleep', d, Math.round(covered(spans) / 60_000))), ...[...this.hearts].map(([d, v]) => day('heart', d, v)), ...pressures.map((p): NumberRow => ({ date: p.date, time: p.time, what: 'pressure', value: p.high!, second: p.low!, unit: '', from: 'Apple Health' }))],
      tracks: [...(weights.length ? [{ id: 'weight', name: 'Weight', unit: weights.at(-1)!.unit }] : []), ...(this.steps.size ? [{ id: 'steps', name: 'Steps', unit: '' }] : []), ...(this.nights.size ? [{ id: 'sleep', name: 'Sleep', unit: 'min' }] : []), ...(this.hearts.size ? [{ id: 'heart', name: 'Resting heart rate', unit: '' }] : []), ...(pressures.length ? [{ id: 'pressure', name: 'Blood pressure', unit: '', two: true }] : [])],
      ...(several ? { note: 'Where a phone and a watch both counted steps, the higher of the two was taken.' } : {}),
    };
  }
}

/** The export.xml inside the zip, as a stream of its bytes. The zip is read where it lies, never whole. */
export async function exportXml(file: Blob): Promise<ReadableStream<Uint8Array> | null> {
  const part = async (from: number, to: number) => new DataView(await file.slice(from, to).arrayBuffer());
  const size = file.size, from = Math.max(0, size - 66_000), end = await part(from, size);
  let e = end.byteLength - 22;
  while (e >= 0 && end.getUint32(e, true) !== 0x06054b50) e -= 1;
  if (e < 0) return null;
  let count = end.getUint16(e + 10, true), length = end.getUint32(e + 12, true), start = end.getUint32(e + 16, true);
  // Past 4 GB, where the list is stands in a record of its own.
  if ((start === 0xffffffff || length === 0xffffffff || count === 0xffff) && e >= 20 && end.getUint32(e - 20, true) === 0x07064b50) {
    const at = Number(end.getBigUint64(e - 12, true)), big = await part(at, at + 56);
    count = Number(big.getBigUint64(32, true)); length = Number(big.getBigUint64(40, true)); start = Number(big.getBigUint64(48, true));
  }
  if (length > 64_000_000) return null;
  const listing = await part(start, start + length);
  let best: { at: number; packed: number; method: number } | null = null;
  for (let p = 0, i = 0; i < count && p + 46 <= listing.byteLength && listing.getUint32(p, true) === 0x02014b50; i += 1) {
    const nameLength = listing.getUint16(p + 28, true), extra = listing.getUint16(p + 30, true), comment = listing.getUint16(p + 32, true);
    const name = new TextDecoder().decode(new Uint8Array(listing.buffer, listing.byteOffset + p + 46, nameLength));
    let packed = listing.getUint32(p + 20, true), at = listing.getUint32(p + 42, true);
    const unpacked = listing.getUint32(p + 24, true);
    for (let x = p + 46 + nameLength; x + 4 <= p + 46 + nameLength + extra; x += 4 + listing.getUint16(x + 2, true)) {
      if (listing.getUint16(x, true) !== 1) continue;
      let f = x + 4;
      if (unpacked === 0xffffffff) f += 8;
      if (packed === 0xffffffff) { packed = Number(listing.getBigUint64(f, true)); f += 8; }
      if (at === 0xffffffff) at = Number(listing.getBigUint64(f, true));
    }
    // The file is named in the phone's own language ("exportación.xml"); the other XML, export_cda.xml, repeats it.
    if (/^[^/]+\/[^/]+\.xml$/i.test(name) && !/_cda\.xml$/i.test(name) && (!best || packed > best.packed)) best = { at, packed, method: listing.getUint16(p + 10, true) };
    p += 46 + nameLength + extra + comment;
  }
  if (!best) return null;
  const head = await part(best.at, best.at + 30), data = best.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const body = file.slice(data, data + best.packed).stream() as ReadableStream<Uint8Array<ArrayBuffer>>;
  return best.method === 0 ? body : best.method === 8 ? body.pipeThrough(new DecompressionStream('deflate-raw')) : null;
}

/** Any of the files, by what is in it. `said` hears how many bytes of a long one were read. */
export async function readFile(file: File, unit: 'lb' | 'kg', said?: (read: number) => void): Promise<Read> {
  const zip = /\.zip$/i.test(file.name), xml = /\.xml$/i.test(file.name);
  if (!zip && !xml) return file.size > 100_000_000 ? { problem: 'That file is too big for a CSV of food or workouts.' } : readCsv(await file.text(), unit);
  try {
    const stream = zip ? await exportXml(file) : (file.stream() as ReadableStream<Uint8Array>);
    if (!stream) return { problem: 'This zip is not Apple Health’s export: there is no export.xml in it.' };
    const read = new AppleHealth(), reader = stream.getReader(), decode = new TextDecoder();
    for (let total = 0; ;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      read.take(decode.decode(value, { stream: true }));
      said?.(total);
    }
    return read.done();
  } catch { return { problem: 'The file could not be read to its end. Copy it to this computer again and try once more.' }; }
}

/** What is new in `found`. The same day's total from the same app takes the place of the one there. */
export function bringIn(was: Happened, found: Found): { now: Happened; food: number; sets: number; numbers: number } {
  const food = new Set(was.food.map((r) => `${r.date} ${r.time} ${r.food} ${r.has.kcal ?? ''} ${r.id}`)), freshFood = found.food.filter((r) => !food.has(`${r.date} ${r.time} ${r.food} ${r.has.kcal ?? ''} ${r.id}`));
  const setKey = (s: SetRow) => `${s.date} ${s.start} ${s.exercise.toLowerCase()} ${s.set} ${s.weight ?? ''} ${s.reps ?? ''}`, sets = new Set(was.sets.map(setKey)), freshSets = found.sets.filter((s) => !sets.has(setKey(s)));
  const key = (r: NumberRow) => `${r.date} ${r.time} ${r.what} ${r.from}`, there = new Map(was.numbers.map((r) => [key(r), r]));
  const freshNumbers = found.numbers.filter((r) => { const w = there.get(key(r)); return !w || w.value !== r.value || w.second !== r.second; }), replaced = new Set(freshNumbers.map(key));
  return {
    now: { food: freshFood.length ? [...was.food, ...freshFood] : was.food, sets: freshSets.length ? [...was.sets, ...freshSets] : was.sets, numbers: freshNumbers.length ? [...was.numbers.filter((r) => !replaced.has(key(r))), ...freshNumbers] : was.numbers },
    food: freshFood.length, sets: freshSets.length, numbers: freshNumbers.length,
  };
}

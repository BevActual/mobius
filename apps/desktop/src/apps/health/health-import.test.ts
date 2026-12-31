import { describe, expect, it } from 'vitest';
import { NOTHING } from './health-format';
import { AppleHealth, bringIn, exportXml, readCsv, readFile, type Found } from './health-import';

const found = (r: ReturnType<typeof readCsv>): Found => { if ('problem' in r) throw new Error(r.problem); return r; };
const APPLE = `<?xml version="1.0"?><!DOCTYPE HealthData [ <!ELEMENT Record ((MetadataEntry)*)> ]><HealthData locale="en_US">
 <Record type="HKQuantityTypeIdentifierStepCount" sourceName="Phone" unit="count" startDate="2026-12-30 08:00:00 -0800" endDate="2026-12-30 08:10:00 -0800" value="900"/>
 <Record type="HKQuantityTypeIdentifierStepCount" sourceName="Watch" unit="count" startDate="2026-12-30 08:00:00 -0800" endDate="2026-12-30 08:10:00 -0800" value="1000"/>
 <Record type="HKQuantityTypeIdentifierStepCount" sourceName="Watch" unit="count" startDate="2026-12-30 09:00:00 -0800" endDate="2026-12-30 09:10:00 -0800" value="200"/>
 <Record type="HKQuantityTypeIdentifierBodyMass" sourceName="Scale" unit="lb" startDate="2026-12-30 07:00:00 -0800" endDate="2026-12-30 07:00:00 -0800" value="181.24"><MetadataEntry key="a" value="b"/></Record>
 <Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Watch" startDate="2026-12-29 23:00:00 -0800" endDate="2026-12-30 03:00:00 -0800" value="HKCategoryValueSleepAnalysisAsleepCore"/>
 <Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Phone" startDate="2026-12-30 02:00:00 -0800" endDate="2026-12-30 06:00:00 -0800" value="HKCategoryValueSleepAnalysisAsleepUnspecified"/>
 <Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Phone" startDate="2026-12-29 21:00:00 -0800" endDate="2026-12-30 08:00:00 -0800" value="HKCategoryValueSleepAnalysisInBed"/>
 <Record type="HKQuantityTypeIdentifierBloodPressureSystolic" unit="mmHg" startDate="2026-12-30 07:05:00 -0800" endDate="2026-12-30 07:05:00 -0800" value="118"/>
 <Record type="HKQuantityTypeIdentifierBloodPressureDiastolic" unit="mmHg" startDate="2026-12-30 07:05:00 -0800" endDate="2026-12-30 07:05:00 -0800" value="76"/>
 <Workout workoutActivityType="HKWorkoutActivityTypeWalking" duration="28.4" durationUnit="min" startDate="2026-12-30 12:05:00 -0800" endDate="2026-12-30 12:33:00 -0800"><WorkoutStatistics type="HKQuantityTypeIdentifierDistanceWalkingRunning" sum="1.42" unit="mi"/></Workout>
</HealthData>`;

/** A zip as an iPhone writes one: the file packed, after another XML it also puts in. */
async function zip(files: [string, string][]): Promise<Blob> {
  const parts: Uint8Array<ArrayBuffer>[] = [], list: Uint8Array<ArrayBuffer>[] = [];
  let at = 0;
  for (const [name, text] of files) {
    const packed = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()), n = new TextEncoder().encode(name);
    const head = new DataView(new ArrayBuffer(30)); head.setUint32(0, 0x04034b50, true); head.setUint16(8, 8, true); head.setUint16(26, n.length, true);
    const row = new DataView(new ArrayBuffer(46)); row.setUint32(0, 0x02014b50, true); row.setUint16(10, 8, true); row.setUint32(20, packed.length, true); row.setUint32(24, text.length, true); row.setUint16(28, n.length, true); row.setUint32(42, at, true);
    parts.push(new Uint8Array(head.buffer), n, packed); list.push(new Uint8Array(row.buffer), n);
    at += 30 + n.length + packed.length;
  }
  const end = new DataView(new ArrayBuffer(22)); end.setUint32(0, 0x06054b50, true); end.setUint16(10, files.length, true); end.setUint32(12, list.reduce((x, p) => x + p.length, 0), true); end.setUint32(16, at, true);
  return new Blob([...parts, ...list, new Uint8Array(end.buffer)]);
}

describe('Apple Health', () => {
  it('reads the zip a piece at a time, and settles a phone and a watch', async () => {
    const file = new File([await zip([['apple_health_export/export_cda.xml', '<x/>'.repeat(900)], ['apple_health_export/export.xml', APPLE]])], 'export.zip');
    const r = found(await readFile(file, 'lb'));
    const value = (what: string) => r.numbers.find((n) => n.what === what);
    expect(value('steps')!.value).toBe(1200);
    expect(value('sleep')).toMatchObject({ date: '2026-12-30', value: 420, unit: 'min' });
    expect(value('weight')).toMatchObject({ value: 181.2, unit: 'lb', time: '07:00' });
    expect(value('pressure')).toMatchObject({ value: 118, second: 76 });
    expect(r.sets).toEqual([expect.objectContaining({ exercise: 'Walk', start: '12:05', minutes: 28, distance: 1.42, far: 'mi' })]);
    expect(r.note).toContain('higher of the two');
  });
  it('is the same however the pieces fall', () => {
    const a = new AppleHealth(), b = new AppleHealth();
    a.take(APPLE);
    for (let i = 0; i < APPLE.length; i += 7) b.take(APPLE.slice(i, i + 7));
    expect(b.done()).toEqual(a.done());
  });
  it('says when a zip or an XML is something else', async () => {
    expect(await exportXml(await zip([['a/readme.txt', 'x']]))).toBeNull();
    expect(await readFile(new File(['<a/>'], 'other.xml'), 'lb')).toHaveProperty('problem');
  });
});

describe('the CSVs', () => {
  it('reads Cronometer’s servings and biometrics', () => {
    const r = found(readCsv('Day,Time,Group,Food Name,Amount,Energy (kcal),Vitamin D (IU),B12 (Cobalamin) (µg),Protein (g)\n2026-12-30,7:50 AM,Breakfast,"Egg, whole",100.00 g,143.00,82,0.9,12.56\n2026-12-30,7:50 AM,Breakfast,Latte,1.00 cup,120,,,6\n', 'lb'));
    expect(r.food.map((f) => [f.time, f.grams, f.amount, f.has])).toEqual([['07:50', 100, '', { kcal: 143, vitd: 2.05, b12: 0.9, protein: 12.56 }], ['07:50', 0, '1.00 cup', { kcal: 120, protein: 6 }]]);
    const b = found(readCsv('Day,Time,Group,Metric,Unit,Amount\n2026-12-30,,Body,Weight,lbs,181.2\n2026-12-30,,Body,Blood Pressure,mmHg,118/76\n2026-12-30,,Body,Sleep,hours,7.5\n', 'lb'));
    expect(b.numbers.map((n) => [n.what, n.value, n.second, n.unit])).toEqual([['weight', 181.2, undefined, 'lb'], ['pressure', 118, 76, ''], ['sleep', 450, undefined, 'min']]);
    expect(readCsv('Date,Energy (kcal)\n2026-12-30,2000\n', 'lb')).toHaveProperty('problem');
  });
  it('reads Strong, with either separator', () => {
    const r = found(readCsv('Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE\n2026-12-28 18:00:00,"Upper body",52m,"Bench Press (Barbell)",W,95.0,8,0,0.0,,,\n2026-12-28 18:00:00,"Upper body",52m,"Bench Press (Barbell)",1,130.0,8,0,0.0,,,\n2026-12-28 18:00:00,"Upper body",52m,"Bench Press (Barbell)",Rest Timer,0,0,0,90,,,\n', 'lb'));
    expect(r.sets.map((s) => [s.exercise, s.set, s.weight, s.unit, s.reps, s.minutes])).toEqual([['Bench press', 'warm-up', 95, 'lb', 8, 52], ['Bench press', '1', 130, 'lb', 8, 52]]);
    expect(r.note).toContain('lb');
    const k = found(readCsv('Workout #;Date;Workout Name;Duration (sec);Exercise Name;Set Order;Weight (kg);Reps;RPE;Distance (meters);Seconds;Notes;Workout Notes\n1;2026-12-28 18:00:00;Upper;3120;Squat (Barbell);1;100;5;;;;;\n', 'lb'));
    expect(k.sets[0]).toMatchObject({ exercise: 'Squat', weight: 100, unit: 'kg', minutes: 52 });
  });
  it('reads Hevy', () => {
    const r = found(readCsv('"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_lbs","reps","distance_miles","duration_seconds","rpe"\n"Legs","28 Dec 2026, 18:05","28 Dec 2026, 18:57","","Squat (Barbell)",,"",0,"normal",185,5,,,\n', 'lb'));
    expect(r.sets[0]).toMatchObject({ date: '2026-12-28', start: '18:05', minutes: 52, workout: 'Legs', exercise: 'Squat', weight: 185, unit: 'lb', reps: 5 });
  });
  it('brings nothing in twice, and a day’s newer total in place of the older', () => {
    const r = found(readCsv('Day,Time,Group,Metric,Unit,Amount\n2026-12-30,,Body,Steps,count,900\n', 'lb'));
    const once = bringIn(NOTHING, r);
    expect(bringIn(once.now, r)).toMatchObject({ numbers: 0 });
    const more = bringIn(once.now, { ...r, numbers: r.numbers.map((n) => ({ ...n, value: 1200 })) });
    expect(more.now.numbers.map((n) => n.value)).toEqual([1200]);
  });
});

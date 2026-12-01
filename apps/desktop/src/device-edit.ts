import { MAX_CONTROLS, MAX_PARTS, PART_KINDS, parseDevice, type Device, type DevicePart, type PartKindName, type PartSetting } from './device-format';

/**
 * Editing a device in the Workbench: each change gives back the device as it would be, read again by `parseDevice`,
 * so a change the format refuses (a loop without a delay, too many parts) is refused with its reason and never reaches
 * the song. Kept apart from the view so it can be tested.
 */
export type Edited = { device: Device } | { error: string };

const check = (d: Device): Edited => parseDevice(JSON.parse(JSON.stringify(d)) as unknown);

/** A new part of `kind`, with every setting at its start, named after its kind (`filter`, `filter2`, …). */
export function addPart(device: Device, kind: PartKindName): Edited & { id?: string } {
  if (kind === 'input' || kind === 'output') return { error: 'A device has one input and one output.' };
  if (device.parts.length >= MAX_PARTS) return { error: `A device holds at most ${MAX_PARTS} parts.` };
  const taken = new Set(device.parts.map((p) => p.id));
  let id: string = kind;
  for (let n = 2; taken.has(id); n++) id = `${kind}${n}`;
  const part: DevicePart = { id, kind };
  for (const [k, s] of Object.entries(PART_KINDS[kind].settings) as [string, PartSetting][]) part[k] = s.start;
  const out = check({ ...device, parts: [...device.parts, part] });
  return 'device' in out ? { ...out, id } : out;
}

/** A part taken out with its cables and its controls. The input and output stay. */
export function removePart(device: Device, id: string): Edited {
  const part = device.parts.find((p) => p.id === id);
  if (!part) return { device };
  if (part.kind === 'input' || part.kind === 'output') return { error: 'The input and the output stay: a device needs both.' };
  const on = (end: string) => end.split('.')[0] === id;
  return check({
    ...device,
    parts: device.parts.filter((p) => p.id !== id),
    cables: device.cables.filter(([a, b]) => !on(a) && !on(b)),
    controls: device.controls.filter((c) => c.part !== id),
  });
}

/** A cable from `from`'s out to `to`: a part's input (`mix.wet`, or the part itself when it has one) or a setting. */
export function connect(device: Device, from: string, to: { part: string; port?: string; param?: string }): Edited {
  const target = device.parts.find((p) => p.id === to.part);
  if (!target) return { error: `There is no part “${to.part}”.` };
  const end = to.param ? `${to.part}.${to.param}` : PART_KINDS[target.kind].inputs.length > 1 && to.port ? `${to.part}.${to.port}` : to.part;
  if (device.cables.some(([a, b]) => a === from && b === end)) return { device };
  return check({ ...device, cables: [...device.cables, [from, end]] });
}

/** The cable at `index` taken out. */
export function disconnect(device: Device, index: number): Edited {
  return check({ ...device, cables: device.cables.filter((_, i) => i !== index) });
}

/** A part's setting changed: a number kept in its range, or one of its words. */
export function setSetting(device: Device, id: string, key: string, value: number | string): Edited {
  const part = device.parts.find((p) => p.id === id);
  const s = part ? (PART_KINDS[part.kind].settings as Record<string, PartSetting>)[key] : undefined;
  if (!part || !s) return { error: `“${id}” has no setting ${key}.` };
  let v: number | string;
  if ('choices' in s) {
    // A map's target is any setting of the track; the device's own checks say whether the name is one.
    if (typeof value !== 'string' || (!s.anyTarget && !s.choices.includes(value))) return { error: `${key} is one of ${s.choices.join(', ')}.` };
    v = value;
  } else {
    if (typeof value !== 'number' || !Number.isFinite(value)) return { error: `${key} is a number.` };
    v = Math.max(s.lo, Math.min(s.hi, value));
  }
  return check({ ...device, parts: device.parts.map((p) => (p.id === id ? { ...p, [key]: v } : p)) });
}

/** A part renamed: letters, digits and dashes, unique; its cables and controls follow it. */
export function renamePart(device: Device, id: string, name: string): Edited {
  const next = name.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);
  if (!/^[a-z]/.test(next)) return { error: 'A part’s name starts with a letter.' };
  if (next === id) return { device };
  if (device.parts.some((p) => p.id === next)) return { error: `There is already a part called “${next}”.` };
  const swap = (end: string) => { const [p, ...rest] = end.split('.'); return p === id ? [next, ...rest].join('.') : end; };
  return check({
    ...device,
    parts: device.parts.map((p) => (p.id === id ? { ...p, id: next } : p)),
    cables: device.cables.map(([a, b]) => [swap(a), swap(b)] as [string, string]),
    controls: device.controls.map((c) => (c.part === id ? { ...c, part: next } : c)),
  });
}

/** Whether a part's setting is a knob on the track: shown (named after the setting, or `label`) or taken off. */
export function setControl(device: Device, part: string, param: string, shown: boolean, label?: string): Edited {
  const has = device.controls.some((c) => c.part === part && c.param === param);
  if (shown === has) return { device };
  if (!shown) return check({ ...device, controls: device.controls.filter((c) => !(c.part === part && c.param === param)) });
  if (device.controls.length >= MAX_CONTROLS) return { error: `A device shows at most ${MAX_CONTROLS} knobs.` };
  const name = (label ?? param).trim().slice(0, 16);
  return check({ ...device, controls: [...device.controls, { label: name.charAt(0).toUpperCase() + name.slice(1), part, param }] });
}

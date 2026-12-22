/** Checks more than one area uses on what crosses the boundary. */

export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const isString = (v: unknown): v is string => typeof v === 'string';
export const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
export const isModelName = (v: unknown): v is string => typeof v === 'string' && v.length >= 1 && v.length <= 200 && !/[\u0000-\u001f\u007f]/.test(v);
export const inRange = (v: unknown, range: { min: number; max: number }): v is number => typeof v === 'number' && Number.isFinite(v) && v >= range.min && v <= range.max;
export const oneOf = <T extends string>(...choices: T[]) => (v: unknown): v is T => typeof v === 'string' && (choices as string[]).includes(v);

/** A change to a group of settings: any of the known fields, each checked. Anything unknown is dropped; nothing valid means null. */
export function parsePatch<T extends object>(checks: { [K in keyof T]: (v: unknown) => v is T[K] }, value: unknown): Partial<T> | null {
  if (!isObject(value)) return null;
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(checks) as Array<keyof T & string>) {
    if (value[key] === undefined) continue;
    if (!checks[key](value[key])) return null;
    patch[key] = value[key];
  }
  return Object.keys(patch).length > 0 ? (patch as Partial<T>) : null;
}
export const isFlag = (v: unknown): v is boolean => typeof v === 'boolean';
/** A time of day as HH:MM (00:00 to 23:59), or empty. */
export const isClock = (v: unknown): v is string => typeof v === 'string' && (v === '' || /^([01]\d|2[0-3]):[0-5]\d$/.test(v));

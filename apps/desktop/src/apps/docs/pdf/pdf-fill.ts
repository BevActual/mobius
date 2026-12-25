/**
 * Mobius filling in a PDF form (docs/design/pdf-app.md, round 3): the form's fields read with pdf.js, each with the
 * words printed beside it so Mobius knows what it asks, given to Mobius as a list; its answers (pdf.fill) put in the
 * fields with pdf-lib (MIT) and shown dashed until the person keeps or discards them.
 */
import { PDFButton, PDFCheckBox, PDFDocument, PDFSignature, PDFDropdown, PDFOptionList, PDFRadioGroup, PDFTextField } from 'pdf-lib';

export type FieldKind = 'text' | 'check' | 'radio' | 'choice';
export interface FormField {
  name: string;
  kind: FieldKind;
  page: number;
  /** The words printed just before or above it, or its tooltip. */
  label: string;
  /** What it has now: text, a choice, or ticked or not. */
  value: string | boolean;
  choices?: string[];
}

/** The fields of a pdf.js widget annotation that matter here. */
export interface RawWidget {
  subtype?: string;
  fieldName?: string;
  fieldType?: string;
  fieldValue?: unknown;
  checkBox?: boolean;
  radioButton?: boolean;
  pushButton?: boolean;
  readOnly?: boolean;
  hidden?: boolean;
  alternativeText?: string;
  exportValue?: string;
  buttonValue?: string;
  options?: { exportValue?: string; displayValue?: string }[];
  rect?: number[];
}
/** A run of words on the page (pdf.js getTextContent items): its text and where it starts (transform e, f). */
export interface RawText { str?: string; transform?: number[]; width?: number }

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

/** The words just left of a field on its line, or else on the line above it, that say what it asks. */
export function wordsBeside(rect: readonly number[], text: readonly RawText[]): string {
  const [x0 = 0, y0 = 0, , y1 = 0] = rect;
  const mid = (y0 + y1) / 2;
  const runs = text.filter((t) => t.str?.trim() && t.transform && t.transform.length >= 6).map((t) => ({ s: t.str!, x: t.transform![4]!, y: t.transform![5]!, w: t.width ?? 0 }));
  const left = runs.filter((r) => Math.abs(r.y - mid) < Math.max(8, (y1 - y0) / 2 + 2) && r.x < x0 + 2).sort((a, b) => a.x - b.x);
  const near = left.filter((r) => x0 - (r.x + r.w) < 220);
  if (near.length) return clean(near.map((r) => r.s).join(' ')).split(' ').slice(-10).join(' ');
  const above = runs.filter((r) => r.y > y1 && r.y - y1 < 26 && r.x < x0 + 200 && r.x + r.w > x0 - 40).sort((a, b) => a.y - b.y || a.x - b.x);
  const line = above.length ? above.filter((r) => Math.abs(r.y - above[0]!.y) < 3) : [];
  return clean(line.map((r) => r.s).join(' ')).split(' ').slice(-10).join(' ');
}

/** The fields on one page (from 1), from its widget annotations and its text; buttons and read-only ones left out. */
export function fieldsOn(page: number, widgets: readonly RawWidget[], text: readonly RawText[]): FormField[] {
  const out: FormField[] = [];
  const radios = new Map<string, FormField>();
  for (const w of widgets) {
    if (w.subtype !== 'Widget' || !w.fieldName || w.pushButton || w.readOnly || w.hidden || w.fieldType === 'Sig') continue;
    const label = clean(w.alternativeText ?? '') || wordsBeside(w.rect ?? [0, 0, 0, 0], text);
    if (w.radioButton) {
      const choice = w.buttonValue ?? w.exportValue ?? '';
      const had = radios.get(w.fieldName);
      if (had) { if (choice && !had.choices!.includes(choice)) had.choices!.push(choice); continue; }
      const f: FormField = { name: w.fieldName, kind: 'radio', page, label, value: typeof w.fieldValue === 'string' && w.fieldValue !== 'Off' ? w.fieldValue : '', choices: choice ? [choice] : [] };
      radios.set(w.fieldName, f);
      out.push(f);
    } else if (w.checkBox) {
      if (out.some((f) => f.name === w.fieldName)) continue;
      out.push({ name: w.fieldName, kind: 'check', page, label, value: typeof w.fieldValue === 'string' && w.fieldValue !== 'Off' && w.fieldValue !== '' });
    } else if (w.fieldType === 'Ch') {
      const choices = (w.options ?? []).map((o) => o.displayValue ?? o.exportValue ?? '').filter(Boolean);
      const v = Array.isArray(w.fieldValue) ? String(w.fieldValue[0] ?? '') : typeof w.fieldValue === 'string' ? w.fieldValue : '';
      out.push({ name: w.fieldName, kind: 'choice', page, label, value: v, choices });
    } else if (w.fieldType === 'Tx') {
      if (out.some((f) => f.name === w.fieldName)) continue;
      out.push({ name: w.fieldName, kind: 'text', page, label, value: typeof w.fieldValue === 'string' ? w.fieldValue : '' });
    }
  }
  return out;
}

/** Whether the PDF has a form with fields to fill in (pdf.js's own field list leaves out fields with no scripts). */
export async function hasFormFields(bytes: Uint8Array): Promise<boolean> {
  try {
    return (await PDFDocument.load(bytes, { updateMetadata: false })).getForm().getFields().some((f) => !f.isReadOnly() && !(f instanceof PDFButton) && !(f instanceof PDFSignature));
  } catch {
    return false;
  }
}

/** The fields as Mobius reads them: one a line, with what each asks, its kind and choices, and what it has now. */
export function fieldsText(fields: readonly FormField[]): string {
  return fields.map((f) => {
    const kind = f.kind === 'check' ? 'checkbox: true or false' : f.kind === 'text' ? 'text' : `one of: ${(f.choices ?? []).map((c) => JSON.stringify(c)).join(', ')}`;
    const now = f.kind === 'check' ? (f.value ? ' (ticked)' : '') : f.value ? ` (now ${JSON.stringify(f.value)})` : '';
    return `- ${JSON.stringify(f.name)} on page ${f.page}${f.label ? `, beside "${f.label}"` : ''}: ${kind}${now}`;
  }).join('\n');
}

const truthy = (v: string | boolean) => (typeof v === 'boolean' ? v : /^(true|yes|on|x|✓|1)$/i.test(v.trim()));

/**
 * Mobius's answers put in the form's fields. A field it names that is not there, a choice the field does not have or
 * text too long for the field is left as it was, and said in `skipped`.
 */
export async function fillFields(bytes: Uint8Array, values: Readonly<Record<string, string | boolean>>): Promise<{ bytes: Uint8Array; filled: string[]; skipped: { name: string; why: string }[] }> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const form = doc.getForm();
  const filled: string[] = [];
  const skipped: { name: string; why: string }[] = [];
  for (const [name, value] of Object.entries(values)) {
    const field = form.getFieldMaybe(name);
    if (!field) { skipped.push({ name, why: 'not in this form' }); continue; }
    if (field.isReadOnly()) { skipped.push({ name, why: 'read only' }); continue; }
    try {
      if (field instanceof PDFTextField) {
        const text = typeof value === 'boolean' ? (value ? 'Yes' : 'No') : value;
        const max = field.getMaxLength();
        if (max !== undefined && text.length > max) { skipped.push({ name, why: `longer than its ${max} letters` }); continue; }
        field.setText(text);
      } else if (field instanceof PDFCheckBox) {
        if (truthy(value)) field.check(); else field.uncheck();
      } else if (field instanceof PDFRadioGroup || field instanceof PDFDropdown || field instanceof PDFOptionList) {
        const want = String(value).trim();
        const options = field.getOptions();
        const pick = options.find((o) => o === want) ?? options.find((o) => o.toLowerCase() === want.toLowerCase());
        if (!pick) {
          if (field instanceof PDFDropdown && field.isEditable() && want) field.select(want);
          else { skipped.push({ name, why: `not one of its choices (${options.join(', ')})` }); continue; }
        } else field.select(pick);
      } else { skipped.push({ name, why: 'not a field Mobius fills' }); continue; }
      filled.push(name);
    } catch (e) {
      skipped.push({ name, why: e instanceof Error ? e.message : String(e) });
    }
  }
  if (filled.length === 0) return { bytes, filled, skipped };
  let out: Uint8Array;
  try {
    out = await doc.save({ useObjectStreams: true });
  } catch {
    // Letters the standard font cannot draw: the values are kept and readers draw them themselves.
    out = await doc.save({ useObjectStreams: true, updateFieldAppearances: false });
  }
  return { bytes: out, filled, skipped };
}

/** What Mobius is asked: the form's fields and the PDF's words, and to answer with pdf.fill. */
export function fillPrompt(workspacePath: string): string {
  return `Fill in this form for me: ${workspacePath}. Its fields are listed first in what is attached, then its words. Use what you know about me (memory, Contacts, my calendar and files) and answer with pdf.fill on that path, giving only the fields you know; never sign for me. Then tell me in a line or two which fields you left empty and why.`;
}

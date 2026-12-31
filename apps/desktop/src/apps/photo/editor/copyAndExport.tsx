// Copying edits from one photo to others, and exporting.
import { useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { type CopyPart, COPY_PARTS, type CopiedEdits, copiedWords } from '../photo-edit';
import { type ExportSettings, readExportSettings, folderName, photoFileName, exportWords } from '../photo-view';
import type { PhotosState } from '../usePhotos';
import { Dialog, Button, Checkbox, Popover, PopoverTitle } from '../../../ui';
import { type ExportFolder, ExportFields } from '../PhotoExport';
import { encode } from '../photo-file';
import { emailFile } from '../../../common/between/email-file';
import { Icon, typing } from './parts';

/** The parts of a photo's edits Copy takes (Adjustments alone at first), kept on this computer. */
export const COPY_KEY = 'mobius.photos.copyParts';
export function copyParts(): CopyPart[] {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(COPY_KEY) ?? 'null');
    if (Array.isArray(v)) return COPY_PARTS.map((c) => c.part).filter((p) => v.includes(p));
  } catch { /* the first time */ }
  return ['adjustments'];
}
export const keepCopyParts = (parts: CopyPart[]) => { try { window.localStorage.setItem(COPY_KEY, JSON.stringify(parts)); } catch { /* not kept */ } };
export const PASTE_HINT = (c: CopiedEdits | null) => (c ? `Paste ${copiedWords(c)} (Ctrl+Shift+V)` : 'Copy a photo’s edits first (Ctrl+Shift+C)');

/** The parts Copy edits takes, remembered for Ctrl+Shift+C. */
export function useCopyParts(): [CopyPart[], (part: CopyPart, on: boolean) => void] {
  const [parts, setParts] = useState<CopyPart[]>(copyParts);
  const set = (part: CopyPart, on: boolean) => setParts((cur) => { const next = COPY_PARTS.map((c) => c.part).filter((p) => (p === part ? on : cur.includes(p))); keepCopyParts(next); return next; });
  return [parts, set];
}
export const COPY_NOTE = 'Pictures placed over the photo, its stars, flag and keywords stay with it.';
/** Choose what to copy, from the photo's name in the one-row bar. */
export function CopyEditsDialog({ onCopy, onClose }: { onCopy: (parts: CopyPart[]) => void; onClose: () => void }) {
  const [parts, set] = useCopyParts();
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Copy edits" description={COPY_NOTE}
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={parts.length === 0} onClick={() => { onCopy(parts); onClose(); }}>Copy</Button></>}>
      <div className="photo-copy-parts" role="group" aria-label="What to copy">
        {COPY_PARTS.map((c) => <Checkbox key={c.part} label={c.name} checked={parts.includes(c.part)} onChange={(on) => set(c.part, on)} />)}
      </div>
    </Dialog>
  );
}
/** Copy edits, from the photo's toolbar: which parts to take, then Copy (Ctrl+Shift+C takes the same parts). */
export function CopyEdits({ onCopy }: { onCopy: (parts: CopyPart[]) => void }) {
  const [open, setOpen] = useState(false);
  const [parts, set] = useCopyParts();
  return (
    <Popover label="Copy edits" open={open} onOpenChange={setOpen} align="end" className="photo-copy"
      trigger={<button type="button" className="strip-btn photo-tb" aria-label="Copy edits" title="Copy edits to paste on other photos (Ctrl+Shift+C)"><Icon d="M7 7V4.5h8.5V13H13M4.5 7H13v8.5H4.5z" /></button>}>
      <PopoverTitle>Copy edits</PopoverTitle>
      <div className="photo-copy-parts" role="group" aria-label="What to copy">
        {COPY_PARTS.map((c) => <Checkbox key={c.part} label={c.name} checked={parts.includes(c.part)} onChange={(on) => set(c.part, on)} />)}
      </div>
      <p className="photo-copy-note">{COPY_NOTE}</p>
      <Button kind="primary" disabled={parts.length === 0} onClick={() => { onCopy(parts); setOpen(false); }}>Copy</Button>
    </Popover>
  );
}
/** How photos are exported, kept on this computer. */
export const EXPORT_KEY = 'mobius.photos.export';
export function useExportSettings(): [ExportSettings, (s: ExportSettings) => void] {
  const [s, setS] = useState<ExportSettings>(() => { try { return readExportSettings(JSON.parse(window.localStorage.getItem(EXPORT_KEY) ?? '{}')); } catch { return readExportSettings({}); } });
  return [s, (next) => { setS(next); try { window.localStorage.setItem(EXPORT_KEY, JSON.stringify(next)); } catch { /* not kept */ } }];
}
/** Saves a drawn photo where the export settings say, and answers with what to tell the person; null when it was not saved. */
export async function saveExport(photos: PhotosState, path: string, drawn: HTMLCanvasElement, s: ExportSettings, quiet = false): Promise<string | null> {
  const { data, ext } = encode(drawn, s);
  if (s.to === 'folder' && photos.exportFolder && photos.chooseExportFolder) {
    const file = await photos.exportOut('folder', path, data, ext);
    return file && `Saved as ${file} in ${folderName(photos.exportFolder)}`;
  }
  const where = await photos.exportPicture(data, path, ext, quiet);
  return where && `Saved as ${where.split('/').pop()}`;
}
/** Puts a drawn photo on a new message in Mail, made as the export settings say. Nothing is sent. */
export async function emailDrawn(photos: PhotosState, path: string, drawn: HTMLCanvasElement, s: ExportSettings): Promise<void> {
  const { data, ext } = encode(drawn, s);
  const file = await photos.exportOut('send', path, data, ext);
  if (file) emailFile({ file, title: photoFileName(path, 'image/jpeg').replace(/\.[^.]+$/, '') });
}
export const COPIED = 'Copied, ready to paste.';
export const NOT_COPIED = 'The photo could not be copied.';
/** Whether Ctrl+C is for the photo: no words are selected or being typed. A slider just moved still has the focus. */
export const copyKey = (e: KeyboardEvent | ReactKeyboardEvent) => (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'c' && !window.getSelection()?.toString()
  && (!typing(e.target) || (e.target instanceof HTMLInputElement && e.target.type === 'range'));

/** Export settings, from beside the Export button: format, size and quality (Lightroom Classic's Export dialog). */
export function ExportOptions({ settings, onChange, out, onExport, count }: { out: ExportFolder; settings: ExportSettings; onChange: (s: ExportSettings) => void; onExport?: () => void; /** Photos an Export here saves. */ count?: number }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover label="Export settings" open={open} onOpenChange={setOpen} align="end" className="photo-export-options"
      trigger={<button type="button" className="strip-btn photo-tb photo-export-more" aria-label="Export settings" title={`Export settings: ${exportWords(settings)}`}><Icon d="M6 8.5l4 4 4-4" /></button>}>
      <PopoverTitle>Export settings</PopoverTitle>
      <ExportFields settings={settings} onChange={onChange} out={out} />
      {onExport && <Button kind="primary" onClick={() => { setOpen(false); onExport(); }}>{count && count > 1 ? `Export ${count} photos` : 'Export'}</Button>}
    </Popover>
  );
}

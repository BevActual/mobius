import { useRef } from 'react';
import { EXPORT_FORMATS, EXPORT_SIZES, PICTURE_FORMATS, formatOf, MAX_WATERMARK, WATERMARK_PLACES, folderName, type ExportSettings, type WatermarkPlace } from './photo-view';
import { Button, Dialog, Select, Slider, TextField } from '../../ui';

/** The folder on this computer exports can go to, and choosing another; `choose` is null where there is no choosing one. */
export interface ExportFolder { folder: string | null; choose: (() => Promise<boolean>) | null }

/** What an exported copy is like: its format, size, quality and watermark (Lightroom Classic's Export dialog), and where it goes. */
export function ExportFields({ settings, onChange, out, path }: { /** The one photo being exported. */ path?: string; settings: ExportSettings; onChange: (s: ExportSettings) => void; out: ExportFolder }) {
  const { folder, choose } = out;
  const as = path === undefined ? settings.format : formatOf(settings, path);
  const same = path === undefined ? '' : ` (${PICTURE_FORMATS.find((f) => f.value === formatOf({ format: 'same' }, path))!.label})`;
  return (
    <div className="photo-export-fields">
      {choose && <Select label="Save in" value={folder && settings.to === 'folder' ? 'folder' : 'album'}
        choices={[{ value: 'album', label: 'The same album' }, ...(folder ? [{ value: 'folder', label: folderName(folder) }] : []), { value: 'choose', label: folder ? 'Another folder…' : 'A folder on this computer…' }]}
        onChange={(v: string) => { if (v === 'choose') void choose().then((chosen) => { if (chosen) onChange({ ...settings, to: 'folder' }); }); else onChange({ ...settings, to: v as ExportSettings['to'] }); }} />}
      <Select label="Format" value={settings.format} choices={EXPORT_FORMATS.map((f) => ({ value: f.value, label: f.value === 'same' ? f.label + same : f.label }))} onChange={(v: string) => onChange({ ...settings, format: v as ExportSettings['format'] })} />
      <Select label="Size" value={String(settings.size)} choices={EXPORT_SIZES.map((x) => ({ value: String(x.value), label: x.label }))} onChange={(v: string) => onChange({ ...settings, size: Number(v) })} />
      {as !== 'png' && <Slider label="Quality" value={settings.quality} min={40} max={100} step={1} onChange={(v) => onChange({ ...settings, quality: v })} />}
      <TextField label="Watermark" placeholder="None, or © Your name" value={settings.watermark} maxLength={MAX_WATERMARK} onChange={(v) => onChange({ ...settings, watermark: v })} />
      {settings.watermark.trim() && <>
        <Select label="Place" value={settings.markPlace} choices={WATERMARK_PLACES.map((p) => ({ value: p.value, label: p.label }))} onChange={(v: string) => onChange({ ...settings, markPlace: v as WatermarkPlace })} />
        <Slider label="Text size" value={settings.markSize} min={2} max={12} step={1} format={(v) => `${v}%`} onChange={(v) => onChange({ ...settings, markSize: v })} />
        <Slider label="Opacity" value={settings.markOpacity} min={10} max={100} step={5} format={(v) => `${v}%`} onChange={(v) => onChange({ ...settings, markOpacity: v })} />
      </>}
    </div>
  );
}

/** Export, from the bar's main button: the settings as they were last time, with Export ready for Enter. */
export function ExportDialog({ count, path, settings, onChange, out, onExport, onClose }: { count: number; path?: string; settings: ExportSettings; onChange: (s: ExportSettings) => void; out: ExportFolder; onExport: () => void; onClose: () => void }) {
  const go = useRef<HTMLButtonElement>(null);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} initialFocus={go} title={count > 1 ? `Export ${count} photos` : 'Export this photo'}
      description="Saves a copy with the edits. The original stays as it is."
      actions={<><Button onClick={onClose}>Cancel</Button><Button ref={go} kind="primary" onClick={() => { onClose(); onExport(); }}>Export</Button></>}>
      <ExportFields settings={settings} onChange={onChange} out={out} {...(path === undefined ? {} : { path })} />
    </Dialog>
  );
}

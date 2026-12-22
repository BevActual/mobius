import { useRef } from 'react';
import { EXPORT_FORMATS, EXPORT_SIZES, MAX_WATERMARK, WATERMARK_PLACES, type ExportSettings, type WatermarkPlace } from './photo-view';
import { Button, Dialog, Select, Slider, TextField } from './ui';

/** What an exported copy is like: its format, size, quality and watermark (Lightroom Classic's Export dialog). */
export function ExportFields({ settings, onChange }: { settings: ExportSettings; onChange: (s: ExportSettings) => void }) {
  return (
    <div className="photo-export-fields">
      <Select label="Format" value={settings.format} choices={EXPORT_FORMATS.map((f) => ({ value: f.value, label: f.label }))} onChange={(v: string) => onChange({ ...settings, format: v as ExportSettings['format'] })} />
      <Select label="Size" value={String(settings.size)} choices={EXPORT_SIZES.map((x) => ({ value: String(x.value), label: x.label }))} onChange={(v: string) => onChange({ ...settings, size: Number(v) })} />
      {settings.format !== 'png' && <Slider label="Quality" value={settings.quality} min={40} max={100} step={1} onChange={(v) => onChange({ ...settings, quality: v })} />}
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
export function ExportDialog({ count, settings, onChange, onExport, onClose }: { count: number; settings: ExportSettings; onChange: (s: ExportSettings) => void; onExport: () => void; onClose: () => void }) {
  const go = useRef<HTMLButtonElement>(null);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} initialFocus={go} title={count > 1 ? `Export ${count} photos` : 'Export this photo'}
      description="Saves a copy with the edits, in the same album. The original stays as it is."
      actions={<><Button onClick={onClose}>Cancel</Button><Button ref={go} kind="primary" onClick={() => { onClose(); onExport(); }}>Export</Button></>}>
      <ExportFields settings={settings} onChange={onChange} />
    </Dialog>
  );
}

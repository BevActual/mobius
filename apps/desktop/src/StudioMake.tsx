import { useEffect, useState } from 'react';
import { Button, NumberField, TextField } from './ui';
import { SAMPLE_DRAG, sampleName } from './StudioSample';

const STORE = 'mobius.music.make';
type Ask = { prompt: string; seconds: number; takes: number; seed: number };

function load(): Ask {
  try {
    const v = JSON.parse(window.localStorage.getItem(STORE) ?? 'null') as Partial<Ask> | null;
    return { prompt: '', seconds: 4, takes: 2, seed: 1, ...v };
  } catch { return { prompt: '', seconds: 4, takes: 2, seed: 1 }; }
}
/** Takes newest first: by name, and by the number a later take of the same words gets ("rain 3" after "rain 2"). */
export function newestFirst(files: readonly string[]): string[] {
  const key = (f: string) => { const m = /^(.*?)(?: (\d+))?\.wav$/i.exec(f); return { stem: m?.[1] ?? f, n: Number(m?.[2] ?? 1) }; };
  return [...files].sort((a, b) => { const x = key(a), y = key(b); return x.stem === y.stem ? y.n - x.n : x.stem < y.stem ? -1 : 1; });
}
const isUrl = (s: string) => /^https?:\/\/\S{3,}$/.test(s.trim());

/**
 * The Browser's Make place (docs/design/sample-generation.md): a sound from words, made on this computer by a sound
 * server (MOSS-SoundEffect, through openmoss) and kept in the song's Samples/Made folder. Each take is listed under
 * the form, to drag onto a sampler, pad or audio track or put on the chosen track with Enter, like any of the song's
 * samples. Nothing is made until Make is pressed, and nothing is sent off the computer.
 */
export function StudioMake({ songPath, made, targetName, onMade, onUseSample }: {
  songPath: string;
  /** The song's samples in Samples/Made. */
  made: string[];
  targetName: string | null;
  /** After takes are saved, so the list is asked for again. */
  onMade: (files: string[]) => void;
  onUseSample?: (file: string) => void;
}) {
  const [ask, setAsk] = useState<Ask>(load);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [setup, setSetup] = useState(false);
  const [address, setAddress] = useState('');
  useEffect(() => { try { window.localStorage.setItem(STORE, JSON.stringify(ask)); } catch { /* not kept */ } }, [ask]);
  useEffect(() => {
    if (!setup) return;
    void window.mobius?.preferences?.get().then((p) => setAddress(p.soundUrl), () => {});
  }, [setup]);
  const music = typeof window === 'undefined' ? undefined : window.mobius?.music;

  const make = async () => {
    if (!music?.makeSound) { setNote('Making sounds needs the Mobius desktop app.'); return; }
    if (!songPath) { setNote('Open a song first: takes are kept in its folder.'); return; }
    if (!ask.prompt.trim()) { setNote('Say what the sound is.'); return; }
    setBusy(true);
    setNote(`Making ${ask.takes === 1 ? 'a take' : `${ask.takes} takes`}…`);
    try {
      const done = await music.makeSound(songPath, ask);
      const files = done.ok ? done.files : done.files ?? [];
      if (files.length) onMade(files);
      setSetup(!done.ok && !!done.setup);
      setNote(done.ok ? null : done.message);
      // The next press makes new takes, not the same ones again.
      if (files.length) setAsk((a) => ({ ...a, seed: a.seed + files.length }));
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    } finally { setBusy(false); }
  };
  const saveAddress = async () => {
    if (!isUrl(address)) return;
    await window.mobius?.preferences?.set({ soundUrl: address.trim() });
    setSetup(false);
    setNote('Saved. Press Make to try it.');
  };

  return (
    <div className="studio-browser-main studio-make">
      <form className="studio-make-form" aria-label="Make a sound" onSubmit={(e) => { e.preventDefault(); if (!busy) void make(); }}>
        <TextField label="Describe the sound" placeholder="a dusty vinyl kick with a short tail" value={ask.prompt} maxLength={500}
          onChange={(prompt) => setAsk((a) => ({ ...a, prompt }))} />
        <div className="studio-make-row">
          <NumberField label="Length" value={ask.seconds} min={0.5} max={30} step={0.5} decimals={1} unit="s" width={4} onChange={(seconds) => setAsk((a) => ({ ...a, seconds }))} />
          <NumberField label="Takes" value={ask.takes} min={1} max={4} step={1} decimals={0} width={2} onChange={(takes) => setAsk((a) => ({ ...a, takes: Math.round(takes) }))} />
          <NumberField label="Seed" value={ask.seed} min={1} max={999999} step={1} decimals={0} width={6} onChange={(seed) => setAsk((a) => ({ ...a, seed: Math.round(seed) }))} />
          <span className="studio-gap" />
          <Button type="submit" disabled={busy || !ask.prompt.trim()} title="Make the takes on this computer">{busy ? 'Making…' : 'Make'}</Button>
        </div>
        {note && <p className="studio-make-note" role="status">{note}</p>}
        {setup && (
          <div className="studio-make-setup">
            <p className="studio-make-note">Mobius’s own sound add-on isn’t here yet. Until it is, run openmoss’s <span className="studio-mono">moss-tts-server</span> with MOSS-SoundEffect on this computer and give its address.</p>
            <div className="studio-make-row">
              <TextField label="Sound server address" value={address} onChange={setAddress} error={address && !isUrl(address) ? 'An address starts with http:// or https://.' : undefined} />
              <Button kind="quiet" disabled={!isUrl(address)} onClick={() => void saveAddress()}>Save</Button>
            </div>
          </div>
        )}
      </form>
      <ul className="studio-library-results" role="listbox" aria-label="Made">
        {made.length === 0 && <li className="side-empty" role="presentation">Takes you make are kept in this song’s Samples, under Made.</li>}
        {newestFirst(made).map((f) => (
          <li key={f} role="option" aria-selected={false} tabIndex={0} draggable className="studio-library-row"
            title={`${targetName ? `Put on ${targetName}` : 'Add as a new Sampler track'} (Enter), or drag onto a sampler, pad or audio track`}
            onDragStart={(e) => { e.dataTransfer.setData(SAMPLE_DRAG, f); e.dataTransfer.effectAllowed = 'copy'; }}
            onDoubleClick={() => onUseSample?.(f)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onUseSample?.(f); } }}>
            <span className="studio-library-name">{sampleName(f)}</span>
            <span className="studio-library-dots" />
            <span className="studio-library-kind">Made</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

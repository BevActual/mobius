import { useEffect, useRef, useState } from 'react';
import { Button, Select, Switch } from '../../ui';
import { DrawingThumb } from './PaintTimeline';
import { FACES, MOUTHS, type Pose } from './paint-mouths';
import { saidOf } from './paint-sound';
import type { PaintState } from './usePaint';
import type { VoiceWords } from './useVoiceWords';

const FACES_KEY = 'mobius.paint.faces';
const facesKept = () => { try { return window.localStorage.getItem(FACES_KEY) !== 'off'; } catch { return true; } };

/** The Mouths panel (docs/design/paint.md, "Animation"): each mouth drawn once, what the voice says, and Mobius puts them on frames. */
export function PaintMouths({ paint, voice, onOpenVoice }: { paint: PaintState; voice: VoiceWords; onOpenVoice?: () => void }) {
  const [faces, setFaces] = useState(facesKept);
  const sounds = paint.open?.sounds ?? [];
  const sound = sounds.find((s) => s.id === paint.mouthsPanel.sound) ?? sounds.find((s) => paint.heardSounds.get(s.id)?.heard.voice) ?? sounds[0] ?? null;
  const known = sound ? saidOf(sound).map((s) => s.text).join(' ') : '';
  const [text, setText] = useState(known);
  useEffect(() => setText(known), [known, sound?.id]);
  const placing = useRef(false);
  const current = paint.layers.find((l) => l.id === paint.current);
  const drawn = (p: Pose) => { const l = paint.poseLayer(p, paint.layers); return l && paint.isDrawn(l.canvas) ? l : null; };
  const ready = MOUTHS.filter((m) => drawn(m.id)).length;
  const turnFaces = (on: boolean) => { setFaces(on); try { window.localStorage.setItem(FACES_KEY, on ? 'on' : 'off'); } catch { /* Not kept. */ } };
  const keepWords = async () => (sound && text.trim() !== known ? voice.type(sound.id, text) : known !== '');
  const place = async () => {
    if (!sound || placing.current) return;
    placing.current = true;
    try {
      if (text.trim() ? await keepWords() : await voice.listen(sound.id)) latest.current.followVoice(sound.id, faces);
    } finally { placing.current = false; }
  };
  // What the words are put to is the picture as it is once they are known.
  const latest = useRef(paint);
  latest.current = paint;

  const tile = ({ id, name, like }: { id: Pose; name: string; like: string }) => {
    const l = drawn(id);
    return (
      <button key={id} type="button" className="paint-mouth" data-pose={id} aria-pressed={current?.pose === id} aria-label={`${name}, ${like}${l ? '' : ', not drawn yet'}`} title={`${name}: ${like}`} onClick={() => paint.drawPose(id)}>
        <span className="paint-mouth-name">{name}</span>
        {l ? <DrawingThumb canvas={l.canvas} stamp={paint.stampOf(l.canvas)} width={72} center /> : <span className="paint-mouth-empty">Draw</span>}
      </button>
    );
  };
  return (
    <div className="paint-mouths">
      <p className="paint-mouths-note">Draw each one once. Mobius puts them on the right frames.</p>
      <div className="paint-mouth-grid" role="group" aria-label="Mouths to draw">{MOUTHS.map(tile)}</div>
      <Switch label="Blinks and brows too" checked={faces} onChange={turnFaces} />
      {faces && <div className="paint-mouth-grid" role="group" aria-label="Blinks and brows to draw">{FACES.map(tile)}</div>}
      {!sound ? (
        <div className="paint-mouths-part">
          <p className="paint-mouths-note">Then add the voice they follow.</p>
          <Button onClick={paint.pickSound} disabled={paint.hearing}>{paint.hearing ? 'Listening…' : 'Add a voice…'}</Button>
        </div>
      ) : (
        <div className="paint-mouths-part">
          {sounds.length > 1 && <Select label="Voice" value={sound.id} choices={sounds.map((s) => ({ value: s.id, label: s.name }))} onChange={(id) => paint.showMouths(id)} />}
          <label className="paint-mouths-said">
            <span>What is said</span>
            <textarea rows={3} value={text} maxLength={20_000} spellCheck={false} disabled={voice.working !== null} placeholder="Type it, or let Mobius listen" onChange={(e) => setText(e.target.value)} onBlur={() => void keepWords()} onKeyDown={(e) => e.stopPropagation()} />
          </label>
          {voice.working !== null ? (
            <div className="paint-mouths-row" role="status" aria-label="Writing down what is said">
              <progress className="paint-progress" aria-label="Listening" max={1} value={voice.working} />
              <Button kind="quiet" onClick={voice.stop}>Stop</Button>
            </div>
          ) : (
            <div className="paint-mouths-row">
              <Button kind="quiet" onClick={() => void voice.listen(sound.id)}>{known ? 'Listen again' : 'Listen'}</Button>
              <Button kind="primary" disabled={ready < 2} title={ready < 2 ? 'Draw at least two mouths first' : undefined} onClick={() => void place()}>Place the mouths</Button>
            </div>
          )}
          {voice.told && <p className="paint-mouths-note" role="status">{voice.told.text}{voice.told.settings && onOpenVoice && <> <button type="button" className="paint-mouths-link" onClick={onOpenVoice}>Voice settings</button></>}</p>}
          {ready < 2 && <p className="paint-mouths-note">Two mouths are enough to start: one closed, one open. A mouth you leave out is stood in for by the one nearest to it.</p>}
          {voice.away && !voice.told && <p className="paint-mouths-note">{`Listening sends the sound to ${voice.away}, which may charge for it. Typing the words does not.`} {onOpenVoice && <button type="button" className="paint-mouths-link" onClick={onOpenVoice}>Listen on this computer instead</button>}</p>}
        </div>
      )}
    </div>
  );
}

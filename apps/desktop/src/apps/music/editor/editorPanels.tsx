/** The editor's panels, and what its bar reads out. */
import { meterOf, FOLLOW_DEFAULT, type Follow, sceneCount, ownLength, type Clip, type ArrangeClip, type Song, drumName, noteName, noteWord, firstPass, builtinDevice, type ClipAudio, type ExpressionName, MAX_EXPRESSION_POINTS, MAX_UNLINKED } from '../song-format';
import type { CSSProperties } from 'react';
import { AudioClipDetail } from '../studio-audio-clip';
import { SongForm, SongWords } from '../StudioSung';
import { isEmpty, partAt, partSpanOf, putSungAgain } from '../song-made';
import { StudioSinger } from '../StudioSinger';
import { previewOn } from '../studio-engine';
import { toggleShown } from '../studio-multiclip';
import { StudioLibrary } from '../StudioLibrary';
import { StudioMixer } from '../StudioMixer';
import { StudioGrooves } from '../StudioGrooves';
import { StudioMidiMap } from '../StudioMidiMap';
import { StudioGenerate } from '../StudioGenerate';
import { commitGroove } from '../studio-groove';
import { StudioTransform } from '../StudioTransform';
import { StudioWorkbench } from '../StudioBench';
import { toggleClipLoop, setClipLoop, position, setVelocity, setChance, setWord, removeNotes, stepsPerBar, stepCells, stepNotes, stepMark, setRowStepExtra, setRowLength, ROW_LENGTH_MIN, setRowStep, nudgeVelocity, panText } from '../studio-view';
import { tempoChanges, tempoAt } from '../studio-tempo';
import { autoChoices, toLane, fromLane, envelopeChoices, setUnlinked, setEnvelope, laneEmpty } from '../studio-auto';
import { Mark, markOf } from '../StudioMarks';
import { ROLL_FOLDS } from '../studio-fold';
import { type PanelSpec, Select, IconButton, NumberField, Button, Segmented, Menu, Slider, StepGrid, AutomationLane, TapTempo, TOOL_ICONS, Readout } from '../../../ui';
import { newPluginEffect, freshPluginId, newPluginInstrument, putPluginInstrument } from '../StudioPlugin';
import { LENGTH_CHOICES, Icon, ICONS, FOLLOW_CHOICES, DETAIL_VIEWS, STEP_VIEWS, GRID_CHOICES, OCTAVE_CHOICES, transformEntries, VEL_H, ENV_H, EXPR_LANES, EXPR_NAMES, exprText, UNIT_CHOICES, KEY_CHOICES } from './parts';
import { StudioDevice } from './StudioDevice';
import type { WithSoundDrops } from './soundDrops';

export function editorPanels(w: WithSoundDrops) {
  const {
    mixerReveal, song, track, setSelected, setTrack, change, mixSource, playing, grooveReveal, midiLearning,
    setMidiLearning, lastControl, listPanels, makeReveal, applyLibraryItem, songs, applySample, makeArrange, making,
    madeSong, onServices, pluginList, applyPlugin, browserTemplates, startFromTemplate, wordsReveal, beat, seek, made,
    setMade, tryMade, editing, view, clip, detail, detailReveal, setEditing, setEditorEl, deviceDrop, clipAt, setClip,
    perBar, arrClip, editClips, span, setGrooveReveal, setDetail, setChips, drumView, setDrumView, stepBar, spanBars,
    setStepBar, grid, setGrid, drums, octave, setStepOct, drawLength, setDrawLength, draw, setDraw, fold, setFold,
    picked, setNotes, setGenerating, setTransforming, others, setShownWith, showExpr, setShowExpr, generating,
    velocity, pickedNotes, chance, wordRun, setWordRun, notes, setPicked, transforming, benchInstrument, setBench,
    saveDevice, benchMidi, benchFx, benchDevice, session, player, sungHere, sungFrom, hearSung, chips, slicesClip,
    proposedKeys, addVoiceLayer, addMelodyTrack, stepRows, rollBeat, setMenu, editOther, focusOthers, setFocusOthers,
    roll, onRollKey, setScrollX, inner, keysW, rbw, rows, rowH, onRollDown, onRollMove, onRollUp, setGesture, setBox,
    heldPitches, dragShift, dragStretch, echoes, box, scrollX, onVelMove, onVelUp, setVelDrag, shownVelocity,
    onVelDown, exprLane, setExprLane, envLane, setEnvLane, pos, setSignature, keyboard, keyOctave, keyVelocity,
    heldName, setKeyboard, page, sessionTake, stop, start,
  } = w;
  const mixerPanel: PanelSpec = { id: 'mixer', name: 'Mixer', dock: 'bottom', keys: 'mod+alt+m', size: 300, reveal: mixerReveal, render: () => (
    <StudioMixer song={song} selected={track?.id ?? null} onSelect={setSelected} setTrack={setTrack} setSong={change} source={mixSource} playing={playing} />
  ) };
  const groovePanel: PanelSpec = { id: 'grooves', name: 'Groove Pool', dock: 'left', keys: 'mod+alt+6', reveal: grooveReveal, render: () => (
    <StudioGrooves song={song} setSong={change} />
  ) };
  const midiMapPanel: PanelSpec = { id: 'midimap', name: 'MIDI map', dock: 'left', keys: 'mod+alt+7', render: () => (
    <StudioMidiMap song={song} setSong={change} track={track} learning={midiLearning} onLearn={setMidiLearning} last={lastControl} />
  ) };
  // The Browser (Live 12's): the Library, Collections and Places in one panel; the songs list is its Songs place.
  const songsList = listPanels[0];
  const libraryPanel: PanelSpec = { id: 'library', name: 'Browser', dock: 'left', shown: true, size: 420, keys: 'mod+alt+b', reveal: makeReveal, render: () => (
    <StudioLibrary songKey={song.key} songTime={{ tempo: song.tempo, signature: meterOf(song) }} target={track ? { name: track.name, drums: track.instrument === 'drums' } : null} onUse={applyLibraryItem} songs={songsList?.render()} songPath={songs.page?.path ?? ''} onUseSample={applySample} arrange={makeArrange} openMake={makeReveal} makeSong={<SongForm making={making} empty={isEmpty(song) || (madeSong ? madeSong.bar === 0 : false)} onServices={onServices} />}
      plugins={{ all: pluginList.all, message: pluginList.message, rescan: pluginList.rescan }} onUsePlugin={(found) => applyPlugin(found, track?.id ?? null)}
      templates={{ items: browserTemplates, onUse: startFromTemplate }} />
  ) };
  const sung = song.sung;
  const wordsPanel: PanelSpec | null = sung ? { id: 'words', name: 'Words', dock: 'right', shown: true, size: 320, reveal: wordsReveal, render: () => (
    <SongWords sung={sung} now={partAt(sung, song.tempo, beat)} making={making} onGo={(i) => seek(sung.start + (partSpanOf(sung, i).from * song.tempo) / 60)}
      onSing={(i, words) => void making.sing(sung, i, words, { tempo: song.tempo, key: song.key, signature: meterOf(song) }, (got) => {
        // Shown dashed like any change Mobius made. A song not kept yet takes it as part of what is being tried.
        const name = sung.parts[i]!.name;
        if (made?.song) {
          const m = made.song;
          let ids: string[] = [];
          change((s) => { ids = putSungAgain(s, got, i, words); }, `sing:${got.file}`);
          setMade({ ...made, tracks: [...new Set([...made.tracks, ...ids])], song: { ...m, takes: m.takes.map((t, k) => (k === m.at ? { ...t, file: got.file, stems: got.stems.length ? got.stems : t.stems, sections: t.sections.map((p) => (p.name === name && p.words === sung.parts[i]!.words ? { ...p, words } : p)) } : t)) } });
          return;
        }
        tryMade(`${name} sung again`, (s) => putSungAgain(s, got, i, words)[0] ?? null);
      })} />
  ) } : null;
  const detailPanel: PanelSpec | null = editing && track && !(view === 'session' && !clip && detail === 'notes') ? { id: 'detail', name: detail === 'notes' ? 'Clip' : 'Sound', dock: 'bottom', group: 'bottom', shown: true, size: detail === 'notes' ? 340 : 440, reveal: detailReveal, onHide: () => setEditing(false), render: () => (
    <div ref={setEditorEl} className="studio-editor" data-instrument={track.instrument} style={{ '--tc': `var(--c-${track.color})` } as CSSProperties} {...deviceDrop(track.id)}>
      <div className="studio-roll-bar" role="toolbar" aria-label={detail === 'notes' ? 'Notes' : 'Sound'}>
        <span className="studio-roll-title"><span className="studio-roll-mark" aria-hidden="true"><Mark kind={markOf(track)} /></span>{track.name}</span>
        {clip && clipAt !== null && detail === 'notes' && <>
          <input className="studio-clip-title" aria-label="Clip name" value={clip.name} maxLength={60} onChange={(e) => setClip(track.id, clipAt, (c) => { c.name = e.target.value; }, `clip-name:${track.id}:${clipAt}`)} />
          <Select inline label="Clip length" value={String(clip.bars)} choices={LENGTH_CHOICES} onChange={(b) => setClip(track.id, clipAt, (c) => { c.bars = Number(b); c.notes = c.notes.filter((n) => n.start < c.bars * perBar); })} />
          {/* Follow Actions (Live 12, 16.7): what plays next on the track once this clip has played a while. */}
          <IconButton label="Follow actions" pressed={!!clip.follow} title={clip.follow ? 'Follow actions on: what plays after this clip' : 'Follow actions: play another clip, or stop, once this one has played'} icon={<Icon d={ICONS.follow} />}
            onClick={() => setClip(track.id, clipAt, (c) => { if (c.follow) delete c.follow; else c.follow = { ...FOLLOW_DEFAULT }; }, `clip-follow:${track.id}:${clipAt}`)} />
          {clip.follow && (() => {
            const f = clip.follow;
            const setFollow = (fn: (x: Follow) => void) => setClip(track.id, clipAt, (c) => { if (c.follow) fn(c.follow); }, `clip-follow:${track.id}:${clipAt}`);
            const after = f.time !== undefined ? `b${f.time}` : `x${f.times ?? 1}`;
            const afterChoices = [{ value: 'x1', label: 'End of clip' }, { value: 'x2', label: '2× clip' }, { value: 'x4', label: '4× clip' }, { value: 'b1', label: '1 beat' }, { value: 'b2', label: '2 beats' }, { value: `b${perBar}`, label: '1 bar' }, { value: `b${perBar * 2}`, label: '2 bars' }, { value: `b${perBar * 4}`, label: '4 bars' }]
              .filter((c, i, all) => all.findIndex((d) => d.value === c.value) === i);
            const scenes = sceneCount(song);
            return (
              <span className="studio-follow" role="group" aria-label="Follow actions">
                <Select inline label="After" value={afterChoices.some((c) => c.value === after) ? after : 'x1'} choices={afterChoices}
                  onChange={(v) => setFollow((x) => { const n = Number(v.slice(1)); delete x.time; delete x.times; if (v[0] === 'b') x.time = n; else if (n > 1) x.times = n; })} />
                <Select inline label="A" value={f.a} choices={FOLLOW_CHOICES} onChange={(v) => setFollow((x) => { x.a = v as Follow['a']; })} />
                <span className="ui-field-label" aria-hidden="true">Chance</span>
                <NumberField label="Chance A" hideLabel value={Math.round(f.chance * 100)} min={0} max={100} step={5} decimals={0} width={3} unit="%" onChange={(v) => setFollow((x) => { x.chance = Math.round(v) / 100; })} />
                <Select inline label="B" value={f.b} choices={FOLLOW_CHOICES} onChange={(v) => setFollow((x) => { x.b = v as Follow['b']; })} />
                {(f.a === 'jump' || f.b === 'jump') && <Select inline label="Jump to" value={String(f.jump ?? 0)} choices={Array.from({ length: scenes }, (_, k) => ({ value: String(k), label: `Slot ${k + 1}` }))} onChange={(v) => setFollow((x) => { x.jump = Number(v); })} />}
              </span>
            );
          })()}
        </>}
        {arrClip && detail === 'notes' && (
          // Live's Clip View loop settings for the Arrange clip opened: its start marker and loop, in beats of its own time.
          <span className="studio-clip-loop" role="group" aria-label={`Loop of ${arrClip.name ?? track.name}`}>
            <IconButton label="Loop clip" pressed={!!arrClip.loop} title={arrClip.loop ? 'Loop on: stretch the clip to repeat it (Ctrl+Up doubles the loop, Ctrl+Down halves it)' : 'Loop'} icon={<Icon d={ICONS.loop} />}
              onClick={() => editClips(track.id, (cs) => toggleClipLoop(cs, arrClip.id), '')} />
            <NumberField label="Start" value={arrClip.offset ?? 0} min={0} max={4096} step={0.25} bigStep={perBar} decimals={2} width={4}
              onChange={(v) => editClips(track.id, (cs) => setClipLoop(cs, arrClip.id, { offset: v }), `clip-offset:${arrClip.id}`)} />
            {arrClip.loop && <>
              <span className="ui-field-label" aria-hidden="true">Loop</span>
              <NumberField label="Loop start" hideLabel value={arrClip.loop.start} min={0} max={4096} step={0.25} bigStep={perBar} decimals={2} width={4}
                onChange={(v) => editClips(track.id, (cs) => setClipLoop(cs, arrClip.id, { loopStart: v }), `clip-loop:${arrClip.id}`)} />
              <span className="ui-field-label" aria-hidden="true">for</span>
              <NumberField label="Loop length" hideLabel value={arrClip.loop.end - arrClip.loop.start} min={0.25} max={4096} step={0.25} bigStep={perBar} decimals={2} width={4}
                onChange={(v) => editClips(track.id, (cs) => setClipLoop(cs, arrClip.id, { loopLength: v }), `clip-loop:${arrClip.id}`)} />
            </>}
          </span>
        )}
        {detail === 'notes' && (() => {
          // The Clip Groove chooser and Commit (Live 12, 14 and 14.1.2), for a MIDI clip: grooves move notes as they play.
          const target = clip && clipAt !== null && !clip.audio ? clip : arrClip && !arrClip.audio ? arrClip : null;
          if (!target) return null;
          const own = clip ? span : arrClip!.loop ? arrClip!.loop.end : ownLength(arrClip!);
          const edit = (fn: (c: Clip | ArrangeClip, s: Song) => void, tag = '') => {
            if (clip && clipAt !== null) change((s) => { const c = s.tracks.find((t) => t.id === track.id)?.slots?.[clipAt]; if (c) fn(c, s); }, tag);
            else if (arrClip) change((s) => { const c = s.tracks.find((t) => t.id === track.id)?.clips.find((k) => k.id === arrClip.id); if (c) fn(c, s); }, tag);
          };
          const pool = song.grooves ?? [];
          return (
            <span className="studio-clip-groove" role="group" aria-label="Clip groove">
              <Select inline label="Groove" value={target.groove ?? ''} choices={[{ value: '', label: 'None' }, ...pool.map((g) => ({ value: g.id, label: g.name }))]}
                onChange={(v) => { if (v) edit((c) => { c.groove = v; }); else edit((c) => { delete c.groove; }); }} />
              {pool.length === 0 && <Button kind="quiet" title="Open the Groove Pool to add a groove" icon={<Icon d={ICONS.pool} />} onClick={() => setGrooveReveal((n) => n + 1)}><span className="studio-word">Groove Pool</span></Button>}
              {target.groove && <Button kind="quiet" title="Write the groove into the notes, then play them as they are" onClick={() => edit((c, s) => { commitGroove(s, c, own); })}>Commit</Button>}
            </span>
          );
        })()}
        <Segmented label="Show" value={detail} choices={DETAIL_VIEWS} onChange={setDetail} />
        {detail === 'device' && <span ref={setChips} className="studio-roll-chips" />}
        {detail === 'notes' && (view === 'arrange' || clip) && !arrClip?.audio && <>
        <Segmented label="View" value={drumView} choices={STEP_VIEWS} onChange={setDrumView} />
        {drumView === 'steps' ? (
          <Select inline hideLabel label="Bar" value={String(Math.min(stepBar, spanBars - 1))} choices={Array.from({ length: spanBars }, (_, b) => ({ value: String(b), label: `Bar ${b + 1}` }))} onChange={(b) => setStepBar(Number(b))} />
        ) : <Select inline label="Grid" value={String(grid)} choices={GRID_CHOICES} onChange={(g) => setGrid(Number(g))} />}
        {drumView === 'steps' && !drums && <span className="studio-step-key">{song.key}</span>}
        {drumView === 'steps' && !drums && <Select inline hideLabel label="Range" value={String(octave)} choices={OCTAVE_CHOICES} onChange={(o) => setStepOct((all) => ({ ...all, [track.id]: Number(o) }))} />}
        {!drums && <Select inline label="Note length" value={String(drawLength)} choices={GRID_CHOICES} onChange={(g) => setDrawLength(Number(g))} />}
        {!(drumView === 'steps') && <IconButton label="Draw" keys="B" pressed={draw} title={draw ? 'Draw mode: drag to write notes a grid step long, or drag over notes to take them out' : 'Draw mode'} icon={<Icon d={ICONS.draw} />} onClick={() => setDraw((d) => !d)} />}
        {!drums && <Menu label="Fold" trigger={<Button kind="quiet" title="Which keys the notes editor shows" aria-pressed={fold !== 'off'} icon={<Icon d={ICONS.fold} />}><span className="studio-word">{fold === 'off' ? 'Fold' : fold === 'scale' ? 'Folded to scale' : 'Folded to notes'}</span></Button>}
          entries={ROLL_FOLDS.map((f) => ({ label: f.label, detail: f.detail, checked: fold === f.value, run: () => setFold(f.value) }))} />}
        {!(drumView === 'steps') && <Menu label="Transform" trigger={<Button kind="quiet" title={picked.size ? 'Change the picked notes' : 'Change all the notes'} icon={<Icon d={ICONS.transform} />}><span className="studio-word">Transform</span></Button>} entries={transformEntries(drums, (fn) => setNotes((n) => fn(n, picked)), grid, span, song.key, clip ? [] : track.clips.map((c) => c.start), () => { setGenerating(false); setTransforming(true); })} />}
        {!(drumView === 'steps') && song.tracks.some((t) => t.id !== track.id && t.kind !== 'audio') && (
          <Menu label="Show tracks" trigger={<Button kind="quiet" pressed={others.length > 0} title="Show other tracks’ notes here too, to edit them side by side (up to eight)" icon={<Icon d={ICONS.together} />}><span className="studio-word">Tracks</span></Button>}
            entries={song.tracks.filter((t) => t.id !== track.id && t.kind !== 'audio').map((t) => ({ label: t.name, checked: others.some((o) => o.track.id === t.id), run: () => setShownWith((s) => toggleShown(s.filter((x) => x !== track.id), t.id, track.id)) }))} />
        )}
        {!drums && <Button kind="quiet" pressed={showExpr} title="Each note’s own pitch bend, slide and pressure (MPE), drawn under the roll for the picked note" icon={<Icon d={ICONS.expression} />} onClick={() => setShowExpr((x) => !x)}><span className="studio-word">Expression</span></Button>}
        {!(drumView === 'steps') && <Button kind="quiet" pressed={generating} title="Write notes with a generator: Rhythm, Seed, Shape, Stacks or Euclidean" icon={<Icon d={ICONS.generate} />} onClick={() => { setTransforming(false); setGenerating((g) => !g); }}><span className="studio-word">Generate</span></Button>}
        <span className="studio-gap" />
        {velocity !== null && !(drumView === 'steps') ? (
          <span className="studio-picked-group">
            <span className="studio-picked">{pickedNotes.length === 1 ? <>{drums ? drumName(pickedNotes[0]!.pitch) : noteName(pickedNotes[0]!.pitch)} at <span className="studio-mono">{position(pickedNotes[0]!.start, song.tempo).bars}</span></> : <><span className="studio-mono">{pickedNotes.length}</span> notes</>}</span>
            <span className="ui-field-label" aria-hidden="true">Velocity</span>
            <Slider className="studio-velocity" label="Velocity" hideLabel hideValue value={Math.round(velocity * 100) / 100} min={0} max={1} step={0.01} format={(v) => String(Math.round(v * 127))} onChange={(v) => setNotes((n) => setVelocity(n, picked, v), 'velocity')} />
            <span className="studio-mono studio-vel-value" aria-hidden="true">{Math.round(velocity * 127)}</span>
            <span className="ui-field-label" aria-hidden="true">Chance</span>
            <Slider className="studio-velocity" label="Chance" hideLabel hideValue value={Math.round((chance ?? 1) * 100) / 100} min={0} max={1} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setNotes((n) => setChance(n, picked, v), 'chance')} />
            <span className="studio-mono studio-vel-value" aria-hidden="true">{Math.round((chance ?? 1) * 100)}%</span>
            {/* Sing: the word this note is sung to (studio-sing.ts). */}
            {!drums && pickedNotes.length === 1 && (
              <input key={`${track.id}:${[...picked][0]}`} className="studio-note-word-field" aria-label="Word" title="The word this note is sung to (Sing). A dash holds the word before."
                placeholder="Word" spellCheck maxLength={40} defaultValue={pickedNotes[0]!.word ?? ''}
                autoFocus={wordRun}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter' || e.key === 'Escape') { setWordRun(false); e.currentTarget.blur(); }
                  // Tab: on to the next (or, with Shift, the last) note in time, to type a line of words note by note.
                  if (e.key === 'Tab') {
                    const at = [...picked][0]!, to = at + (e.shiftKey ? -1 : 1);
                    if (to < 0 || to >= notes.length) return;
                    e.preventDefault();
                    const w = e.currentTarget.value;
                    if ((pickedNotes[0]?.word ?? '') !== noteWord(w)) setNotes((n) => setWord(n, picked, w), 'word');
                    setWordRun(true);
                    setPicked(new Set([to]));
                  }
                }}
                onBlur={(e) => { setWordRun(false); const w = e.currentTarget.value; if (e.currentTarget.isConnected && (pickedNotes[0]?.word ?? '') !== noteWord(w)) setNotes((n) => setWord(n, picked, w), 'word'); }} />
            )}
            <span className="studio-picked-sep" aria-hidden="true" />
            <Button kind="quiet" danger aria-label="Delete notes" title="Delete" keys="Delete" onClick={() => { setNotes((n) => removeNotes(n, picked)); setPicked(new Set()); }}>Delete</Button>
          </span>
        ) : null}
        </>}
      </div>
  {transforming && detail === 'notes' && drumView !== 'steps' && (view === 'arrange' || clip) && !arrClip?.audio && (
    <StudioTransform key={`${track.id}:${clipAt ?? ''}:${arrClip?.id ?? ''}`} notes={notes} picked={picked} place={{ grid, total: span, key: song.key, drums, edges: clip ? [] : track.clips.map((c) => c.start) }}
      onSet={(out) => setNotes(() => out, 'transform')} onClose={() => setTransforming(false)} />
  )}
  {generating && detail === 'notes' && drumView !== 'steps' && (view === 'arrange' || clip) && !arrClip?.audio && (
    <StudioGenerate key={`${track.id}:${clipAt ?? ''}:${arrClip?.id ?? ''}`} notes={notes} from={arrClip ? arrClip.start : 0}
      span={arrClip ? firstPass(arrClip).to - firstPass(arrClip).from : span} songKey={song.key} drums={drums}
      onSet={(n) => setNotes(() => n, 'generate')} onClose={() => setGenerating(false)} />
  )}
  {detail === 'device' && benchInstrument ? (
    <StudioWorkbench device={benchInstrument} builtIn={false} on={track.instrumentOn !== false} color={track.color} levelOf={() => null} onClose={() => setBench(null)} onSave={saveDevice}
      onChange={(next) => setTrack(track.id, (t) => { if (t.instrument === 'device') t.device = next; }, 'bench:instrument')} />
  ) : detail === 'device' && benchMidi ? (
    <StudioWorkbench device={benchMidi.effect.device} builtIn={false} on={benchMidi.effect.on !== false} color={track.color} levelOf={() => null} onClose={() => setBench(null)} onSave={saveDevice}
      targets={benchMidi.where === 'mod' ? autoChoices(track, song.returns ?? []) : undefined}
      onChange={(next) => setTrack(track.id, (t) => { const e = benchMidi.where === 'midi' ? t.midiFx?.[benchMidi.at] : t.mods?.[benchMidi.at]; if (e?.kind === 'device') e.device = next; }, `bench:${benchMidi.where}${benchMidi.at}`)} />
  ) : detail === 'device' && benchFx && benchDevice ? (
    <StudioWorkbench device={benchDevice} builtIn={benchFx.kind !== 'device'} on={benchFx.on} color={track.color} onSave={saveDevice}
      levelOf={(part) => (session.current ?? player.current)?.level?.(track.id, benchFx.id, part) ?? null} onClose={() => setBench(null)}
      onChange={benchFx.kind === 'device' ? (next) => setTrack(track.id, (t) => { const e = t.fx?.find((x) => x.id === benchFx.id); if (e?.kind === 'device') e.device = next; }, `bench:${benchFx.id}`) : undefined}
      onCopy={() => setTrack(track.id, (t) => {
        const at = t.fx?.findIndex((x) => x.id === benchFx.id) ?? -1;
        const made = benchFx.kind === 'device' ? null : builtinDevice(benchFx);
        if (at < 0 || !made || !t.fx) return;
        const side = 'sidechain' in benchFx ? benchFx.sidechain : undefined;
        t.fx[at] = { id: benchFx.id, kind: 'device', on: benchFx.on, device: made, ...(side ? { sidechain: side } : {}) };
      })} />
  ) : detail === 'device' ? (
    <StudioDevice singer={sungHere && <StudioSinger key={sungHere.id} clip={sungHere} trackId={track.id} songPath={songs.page?.path ?? ''} notesNow={sungFrom(sungHere)} onHear={(from, to) => hearSung(sungHere, from, to)} />} chips={chips} track={track} tempo={song.tempo} onNotesInOrder={(notes) => slicesClip(track.id, notes)} levelOf={(k) => mixSource()?.level?.(track.id, '@chain', k) ?? null} playing={playing} returns={song.returns ?? []} sources={song.tracks.filter((x) => x.id !== track.id).map((x) => ({ id: x.id, name: x.name }))} songPath={songs.page?.path ?? ''} songKey={song.key} proposed={proposedKeys} onOpen={(fx) => setBench({ track: track.id, fx })}
      plugins={pluginList.found} onAddPlugin={async (found) => {
        const made = await newPluginEffect(freshPluginId(song), found);
        if (typeof made === 'string') return made;
        setTrack(track.id, (t) => { t.fx = [...(t.fx ?? []), made]; }, 'plugin:add');
        return null;
      }}
      instruments={pluginList.instruments} onPluginInstrument={async (found) => {
        const made = await newPluginInstrument(track.id, found);
        if (typeof made === 'string') return made;
        setTrack(track.id, (t) => { putPluginInstrument(t, made); }, 'plugin:instrument');
        return null;
      }} onTrack={(fn, tag) => setTrack(track.id, fn, tag ? `${tag}:${track.id}` : '')} />
  ) : arrClip?.audio ? (
    <AudioClipDetail clip={arrClip as ArrangeClip & { audio: ClipAudio }} track={track} returns={song.returns ?? []} tempo={song.tempo} songKey={song.key} songPath={songs.page?.path ?? ''}
      onClip={(fn, tag) => editClips(track.id, (cs) => cs.map((x) => { if (x.id !== arrClip.id) return x; const y = { ...x }; fn(y); return y; }), tag)}
      onLayer={(kind, tune) => addVoiceLayer(track.id, arrClip.id, kind, tune)}
      onMelody={(instrument, notes) => addMelodyTrack(track.id, arrClip.id, instrument, notes)} />
  ) : drumView === 'steps' ? (() => {
    const rowLengthOf = (pitch: number): number | undefined => { const l = track.stepRows?.[String(pitch)]; return l && l < spanBars * stepsPerBar(perBar) ? l : undefined; };
    return (
    <div className="studio-steps">
      <p className="studio-dev-note studio-steps-hint">{drums ? 'Click a step to switch it on or off, Shift+click for an accent.' : 'Rows are the notes of the key. Click a step to play that note there, Shift+click for an accent.'}</p>
      <StepGrid fill label={`Steps of ${track.name}, bar ${Math.min(stepBar, spanBars - 1) + 1}`} rows={stepRows} cells={stepCells(notes, Math.min(stepBar, spanBars - 1), stepRows.map((r) => Number(r.id)), perBar)}
        now={playing && rollBeat >= 0 && Math.floor(rollBeat / perBar + 1e-9) === Math.min(stepBar, spanBars - 1) ? Math.floor((rollBeat - Math.floor(rollBeat / perBar + 1e-9) * perBar) * 4) : undefined}
        marks={stepNotes(notes, Math.min(stepBar, spanBars - 1), stepRows.map((r) => Number(r.id)), perBar).map((row) => row.map(stepMark))}
        lengths={stepRows.map((r) => rowLengthOf(Number(r.id)))} first={Math.min(stepBar, spanBars - 1) * stepsPerBar(perBar)}
        onMenu={(row, step, x, y) => {
          // A step's Repeat and Chance (Live 13's step sequencer tabs), and its row's length, from its menu.
          const pitch = Number(stepRows[row]!.id);
          const bar = Math.min(stepBar, spanBars - 1);
          const at = bar * stepsPerBar(perBar) + step;
          const total = spanBars * stepsPerBar(perBar);
          const own = rowLengthOf(pitch);
          const n = stepNotes(notes, bar, [pitch], perBar)[0]![step];
          const set = (extra: { chance?: number; repeat?: number }) => setNotes((ns) => setRowStepExtra(ns, pitch, at, extra, own, total), 'steps');
          const setLength = (length: number | undefined) => setNotes((ns) => (length ? setRowLength(ns, pitch, length, total) : ns), '', (t) => {
            const rows = { ...t.stepRows };
            if (length) rows[String(pitch)] = length; else delete rows[String(pitch)];
            if (Object.keys(rows).length > 0) t.stepRows = rows; else delete t.stepRows;
          });
          // Live 13's row length: the row ends at this step and plays again from its start.
          const lengthItems = [
            ...(at + 1 >= ROW_LENGTH_MIN && at + 1 < total ? [{ label: `End row here (${at + 1} Steps)`, checked: own === at + 1, separated: !!n, run: () => setLength(at + 1) }] : []),
            ...(own ? [{ label: 'Play row through clip', separated: !n && !(at + 1 >= ROW_LENGTH_MIN && at + 1 < total), run: () => setLength(undefined) }] : []),
          ];
          if (!n && lengthItems.length === 0) return;
          setMenu({ x, y, label: `${stepRows[row]!.name}, step ${step + 1}`, items: [
            ...(n ? [
              ...[1, 2, 3, 4, 6, 8].map((r) => ({ label: r === 1 ? 'Play once' : `Repeat ${r} Times`, checked: (n.repeat ?? 1) === r, run: () => set({ repeat: r }) })),
              ...[1, 0.75, 0.5, 0.25, 0.1].map((c, i) => ({ label: c === 1 ? 'Always play' : `${Math.round(c * 100)}% Chance`, checked: (n.chance ?? 1) === c, separated: i === 0, run: () => set({ chance: c }) })),
            ] : []),
            ...lengthItems,
          ] });
        }}
        onChange={(row, step, v) => {
          const pitch = Number(stepRows[row]!.id);
          if (v > 0) { previewOn(track, pitch, v, drums ? undefined : 0.3, track.pads?.[pitch]); }
          const at = Math.min(stepBar, spanBars - 1) * stepsPerBar(perBar) + step;
          setNotes((n) => setRowStep(n, pitch, at, v, drums ? 0.25 : drawLength, rowLengthOf(pitch), spanBars * stepsPerBar(perBar)), 'steps');
        }} />
    </div>
    );
  })() : <>
  {/* How to draw, while there is nothing drawn yet; the bar keeps to controls so none of them is cut short. */}
  {notes.length === 0 && <p className="studio-dev-note studio-roll-hint">{draw ? 'Drag along a row to write a note in each grid step, or start on a note to take notes out. B leaves draw mode.' : 'Click to draw a note, drag to move it, drag its end to stretch it. B draws a run of notes.'}</p>}
  {others.length > 0 && (
    <div className="studio-multi" role="group" aria-label="Tracks shown">
      <span className="studio-multi-bar" data-editing style={{ ['--oc' as string]: `var(--c-${track.color})` }} title={`Editing ${track.name}`}>{track.name}</span>
      {others.map((o) => (
        <span key={o.track.id} className="studio-multi-item">
          <button type="button" className="studio-multi-bar" style={{ ['--oc' as string]: `var(--c-${o.track.color})` }} title={`Edit ${o.track.name}’s notes`} onClick={() => editOther(o.track.id)}>{o.track.name}</button>
          <button type="button" className="studio-multi-close" aria-label={`Stop showing ${o.track.name}`} onClick={() => setShownWith((s) => s.filter((x) => x !== o.track.id))}>×</button>
        </span>
      ))}
      <span className="studio-gap" />
      <IconButton label="Focus" keys="N" pressed={focusOthers} title={focusOthers ? 'Focus: the other tracks’ notes are gray' : 'Focus off: every track’s notes in its color'} icon={<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="3" /><path d="M3 7V4h3M14 4h3v3M17 13v3h-3M6 16H3v-3" /></svg>} onClick={() => setFocusOthers((f) => !f)} />
    </div>
  )}
  <div className="studio-roll" data-focus={focusOthers || undefined} ref={roll} data-own-keys="mod+j" role="grid" aria-label={`Notes of ${track.name}`} aria-multiselectable="true" tabIndex={0} onKeyDown={onRollKey} onScroll={(e) => setScrollX(e.currentTarget.scrollLeft)}>
    <div
      className="studio-roll-inner" data-draw={draw || undefined}
      ref={inner}
      style={{ width: keysW + span * rbw, height: rows.length * rowH, ['--row' as string]: `${rowH}px`, ['--keys' as string]: `${keysW}px` }}
      onPointerDown={onRollDown}
      onPointerMove={onRollMove}
      onPointerUp={onRollUp}
      onPointerCancel={() => { setGesture(null); setBox(null); }}
    >
      {rows.map((r, i) => (
        <div key={r.pitch} className="studio-row" role="row" data-shade={r.shade || undefined} data-black={r.black || undefined} style={{ top: i * rowH, height: rowH }}>
          <span className="studio-key" role="rowheader" data-black={r.black || undefined} data-c={r.c || undefined} data-drum={drums || undefined} data-on={heldPitches.has(r.pitch) || undefined} onPointerDown={(e) => { e.stopPropagation(); previewOn(track, r.pitch, undefined, undefined, track.pads?.[r.pitch]); }}>{r.label}</span>
          <div
            className="studio-row-cells"
            role="gridcell"
            aria-label={`${r.label} row`}
            style={{ width: span * rbw, backgroundSize: `${rbw * grid}px 100%, ${rbw}px 100%, ${rbw * perBar}px 100%` }}
          >
            {notes.map((n, j) => {
              if (n.pitch !== r.pitch) return null;
              const isPicked = picked.has(j);
              const left = n.start * rbw + (isPicked && dragShift ? dragShift.db * rbw : 0);
              const width = Math.max(4, (n.length + (isPicked ? dragStretch : 0)) * rbw - 1);
              return (
                <span
                  key={j}
                  className="studio-note"
                  data-i={j}
                  data-picked={isPicked || undefined}
                  data-instrument={track.instrument}
                  role="button"
                  aria-pressed={isPicked}
                  aria-label={`${r.label} at beat ${n.start + 1}, ${n.length} beats${n.chance !== undefined && n.chance < 1 ? `, ${Math.round(n.chance * 100)}% chance` : ''}${n.word ? `, sung “${n.word}”` : ''}`}
                  data-chance={n.chance !== undefined && n.chance < 1 || undefined}
                  style={{ left, width, transform: isPicked && dragShift ? `translateY(${dragShift.dr * rowH}px)` : undefined, ['--vel' as string]: n.velocity }}
                >{n.word && width > 18 && <span className="studio-note-word" aria-hidden="true">{n.word}</span>}{width > 10 && <span className="studio-note-end" aria-hidden="true" />}</span>
              );
            })}
            {echoes.map((n, j) => (n.pitch !== r.pitch ? null : (
              <span key={`e${j}`} className="studio-note" data-echo aria-hidden="true" data-instrument={track.instrument}
                style={{ left: n.start * rbw, width: Math.max(4, n.length * rbw - 1), ['--vel' as string]: n.velocity }} />
            )))}
            {/* Another track's notes (10.8): its colour, or grey in Focus; a press makes it the track edited. */}
            {others.map((o) => o.notes.map((n, j) => (n.pitch !== r.pitch ? null : (
              <span key={`o${o.track.id}:${j}`} className="studio-note" data-other data-track={o.track.id} role="button" tabIndex={-1}
                aria-label={`${o.track.name}: ${r.label} at beat ${n.start + 1}`} title={`${o.track.name}: press to edit its notes`}
                onPointerDown={(e) => { e.stopPropagation(); e.preventDefault(); editOther(o.track.id); }}
                style={{ left: n.start * rbw, width: Math.max(4, n.length * rbw - 1), ['--oc' as string]: `var(--c-${o.track.color})` }} />
            ))))}
          </div>
        </div>
      ))}
      {box && (() => {
        const [b0, b1] = box.b0 < box.b1 ? [box.b0, box.b1] : [box.b1, box.b0];
        const [r0, r1] = box.r0 < box.r1 ? [box.r0, box.r1] : [box.r1, box.r0];
        return <span className="studio-box" style={{ left: keysW + b0 * rbw, width: (b1 - b0) * rbw, top: r0 * rowH, height: (r1 - r0 + 1) * rowH }} aria-hidden="true" />;
      })()}
      {rollBeat >= 0 && <span className="studio-playhead" style={{ left: keysW + rollBeat * rbw }} aria-hidden="true" />}
    </div>
  </div>
  <div className="studio-vel" role="group" aria-label={`Velocity of ${track.name}`} style={{ height: VEL_H, ['--keys' as string]: `${keysW}px` }}>
    <span className="studio-vel-label" aria-hidden="true">Velocity</span>
    <div className="studio-vel-inner" style={{ width: span * rbw, transform: `translateX(${-scrollX}px)`, backgroundSize: `${rbw}px 100%, ${rbw * perBar}px 100%` }} onPointerMove={onVelMove} onPointerUp={onVelUp} onPointerCancel={() => setVelDrag(null)}>
      {notes.map((n, j) => {
        const v = shownVelocity(j, n.velocity);
        const label = drums ? drumName(n.pitch) : noteName(n.pitch);
        return (
          <span
            key={j}
            className="studio-vel-bar"
            role="slider"
            tabIndex={-1}
            aria-label={`Velocity of ${label} at beat ${n.start + 1}`}
            aria-valuemin={0}
            aria-valuemax={127}
            aria-valuenow={Math.round(v * 127)}
            data-picked={picked.has(j) || undefined}
            style={{ left: n.start * rbw, height: `${Math.max(2, v * (VEL_H - 8))}px` }}
            onPointerDown={(e) => onVelDown(e, j)}
            onKeyDown={(e) => { if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return; e.preventDefault(); e.stopPropagation(); setNotes((ns) => nudgeVelocity(ns, picked.has(j) ? picked : new Set([j]), (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 0.1 : 1 / 127)), 'velocity'); }}
          />
        );
      })}
      {rollBeat >= 0 && <span className="studio-playhead" style={{ left: rollBeat * rbw }} aria-hidden="true" />}
    </div>
  </div>
  {/* The picked note's own expression (Live 12's Note Expression, MPE): its bend, slide or pressure drawn over its length. */}
  {!drums && showExpr && pickedNotes.length !== 1 && (
    <div className="studio-env studio-expr" role="group" aria-label="Note expression" style={{ height: ENV_H, ['--keys' as string]: `${keysW}px` }}>
      <p className="studio-expr-hint">Pick one note to draw its own pitch bend, slide or pressure.</p>
    </div>
  )}
  {!drums && showExpr && pickedNotes.length === 1 && (() => {
    const at = [...picked][0]!, n = notes[at]!;
    const range = EXPR_LANES[exprLane];
    const was = n[exprLane] ?? [];
    const label = `${EXPR_NAMES[exprLane]} of ${noteName(n.pitch)}`;
    return (
      <div className="studio-env studio-expr" role="group" aria-label={`Expression of ${noteName(n.pitch)}`} style={{ height: ENV_H, ['--keys' as string]: `${keysW}px` }}>
        <span className="studio-vel-label studio-env-label">
          <button type="button" className="studio-auto-name" aria-haspopup="menu" title="Choose the note's expression line: its own pitch bend, slide or pressure (MPE)" aria-label={`Note expression: ${EXPR_NAMES[exprLane]}`}
            onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom, label: 'Note expression', items: (Object.keys(EXPR_NAMES) as ExpressionName[]).map((k) => ({ label: `${EXPR_NAMES[k]}${n[k]?.length ? ' •' : ''}`, checked: k === exprLane, run: () => setExprLane(k) })) }); }}>{EXPR_NAMES[exprLane]}</button>
        </span>
        <div className="studio-env-inner" style={{ width: span * rbw, transform: `translateX(${-scrollX}px)` }}>
          <div className="studio-env-clip" style={{ left: n.start * rbw, width: n.length * rbw }}>
            <AutomationLane className="studio-env-lane" label={label} head={false} color={track.color} points={toLane(was, range)} beats={n.length} pxPerBeat={rbw} grid={grid / 4} empty={exprLane === 'bend' ? 0.5 : exprLane === 'slide' ? 0.5 : 1}
              format={(v) => exprText(exprLane, range.lo + v * (range.hi - range.lo))}
              onChange={(next) => setNotes((ns) => ns.map((x, j) => {
                if (j !== at) return x;
                const y = { ...x };
                const points = fromLane(next, was, range).slice(0, MAX_EXPRESSION_POINTS);
                if (points.length > 0) y[exprLane] = points; else delete y[exprLane];
                return y;
              }), `expr:${exprLane}`)} />
          </div>
        </div>
      </div>
    );
  })()}
  {(clip || arrClip) && (() => {
    // The open clip's envelope (Live 12, 27), in its own beats: a Session clip fills the editor; an Arrange clip's own
    // beat 0 sits where its start would be, its offset back, and the lane shows its first time round its loop.
    const c = (clip ?? arrClip)!;
    // A looped clip's envelope goes round its loop as its notes do, so its lane ends at the loop's end.
    const own = clip ? span : arrClip!.loop ? arrClip!.loop.end : ownLength(arrClip!);
    const at = clip ? 0 : arrClip!.start - (arrClip!.offset ?? 0);
    const choices = envelopeChoices(song.returns, track);
    const envKey = clip ? `${track.id}:${clipAt}` : arrClip!.id;
    const lane = choices.find((x) => x.name === envLane[envKey]) ?? choices[0]!;
    const was = c.envelopes?.[lane.name] ?? [];
    const name = (clip ? clip.name : arrClip!.name) ?? track.name;
    // Unlinked (Live 12, 27.3): the envelope goes round its own loop from when the clip starts, so its lane runs to
    // that loop's end, which may pass the clip's.
    const loop = c.unlinked?.[lane.name];
    const laneBeats = loop ? Math.max(own, loop.end) : own;
    const unlink = (next: { start: number; end: number } | null) => {
      if (clip && clipAt !== null) setClip(track.id, clipAt, (x) => setUnlinked(x, lane.name, next), `unlink:${lane.name}`);
      else if (arrClip) editClips(track.id, (cs) => cs.map((x) => { if (x.id !== arrClip.id) return x; const y = { ...x }; setUnlinked(y, lane.name, next); return y; }), `unlink:${arrClip.id}:${lane.name}`);
    };
    const put = (next: { beat: number; value: number }[]) => {
      const points = fromLane(next, was, lane);
      if (clip && clipAt !== null) setClip(track.id, clipAt, (x) => setEnvelope(x, lane.name, points), `env:${lane.name}`);
      else if (arrClip) editClips(track.id, (cs) => cs.map((x) => { if (x.id !== arrClip.id) return x; const y = { ...x }; setEnvelope(y, lane.name, points); return y; }), `env:${arrClip.id}:${lane.name}`);
    };
    return (
      <div className="studio-env" role="group" aria-label={`Envelopes of ${name}`} style={{ height: ENV_H, ['--keys' as string]: `${keysW}px` }}>
        <span className="studio-vel-label studio-env-label">
          <button type="button" className="studio-auto-name" aria-haspopup="menu" title={`${lane.label}: choose the setting this envelope moves`} aria-label={`${name} envelope: ${lane.label}`}
            onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom, label: `${name} envelopes`, items: [...choices.map((x) => ({ label: `${x.label}${c.envelopes?.[x.name]?.length ? ' •' : ''}`, checked: x.name === lane.name, run: () => setEnvLane((m) => ({ ...m, [envKey]: x.name })) })),
              { label: `Unlink ${lane.label} from the clip`, checked: !!loop, separated: true, run: () => unlink(loop ? null : { start: 0, end: own }) }] }); }}>{lane.label}</button>
        </span>
        <div className="studio-env-inner" style={{ width: span * rbw, transform: `translateX(${-scrollX}px)` }}>
          <div className="studio-env-clip" style={{ left: at * rbw, width: laneBeats * rbw }}>
            {loop && <span className="studio-env-loop" aria-hidden="true" style={{ left: loop.start * rbw, width: (loop.end - loop.start) * rbw }} />}
            <AutomationLane className="studio-env-lane" label={`${lane.label} envelope`} head={false} color={track.color} points={toLane(was, lane)} beats={laneBeats} pxPerBeat={rbw} empty={laneEmpty(lane)}
              format={lane.name === 'pan' ? (v) => panText(v * 2 - 1) : undefined} onChange={put} />
          </div>
        </div>
        {loop && (
          <div className="studio-env-unlinked" role="group" aria-label={`${lane.label} envelope loop`}>
            <NumberField label="Loop start" value={loop.start} min={0} max={loop.end - 0.25} step={0.25} decimals={2} width={5} onChange={(v) => unlink({ start: v, end: loop.end })} />
            <NumberField label="Loop end" value={loop.end} min={loop.start + 0.25} max={MAX_UNLINKED} step={0.25} decimals={2} width={5} onChange={(v) => unlink({ start: loop.start, end: v })} />
          </div>
        )}
      </div>
    );
  })()}
  </>}
    </div>
  ) } : null;
  const readouts = (
          <span className="studio-readouts" role="group" aria-label="Song">
            <span className="studio-readout studio-pos" aria-label="Position" role="status" title={pos.time}>{pos.bars.split('.').join(' . ')}</span>
            <span className="studio-readout-dot" aria-hidden="true">·</span>
            {/* With a tempo line, Arrange reads the tempo where the playhead is; the line is changed in its lane. */}
            <label className="studio-readout studio-tempo" title={view === 'arrange' && tempoChanges(song) ? 'Tempo here, from the Song tempo line: change it in its lane (Automation)' : 'Tempo, in beats per minute'}>
              {view === 'arrange' && tempoChanges(song)
                ? <input aria-label="Tempo" type="number" readOnly value={Math.round(tempoAt(song, beat))} />
                : <input aria-label="Tempo" type="number" min={30} max={300} value={song.tempo} onChange={(e) => { const v = Number(e.target.value); if (v >= 30 && v <= 300) change((s) => { s.tempo = Math.round(v); }, 'tempo'); }} />}
              <span aria-hidden="true">bpm</span>
            </label>
            <span className="studio-readout-dot" aria-hidden="true">·</span>
            {/* The time signature, as Live's control bar has it: beats in a bar, over the note they count in. */}
            <span className="studio-readout studio-meter" role="group" aria-label="Time signature" title="Time signature: beats in a bar, over the note each beat is">
              <input aria-label="Beats in a bar" type="number" min={1} max={32} value={meterOf(song)[0]} onChange={(e) => { const v = Math.round(Number(e.target.value)); if (v >= 1 && v <= 32) setSignature(v, meterOf(song)[1]); }} />
              <span aria-hidden="true">/</span>
              <Select label="Beat unit" hideLabel quiet value={String(meterOf(song)[1])} choices={UNIT_CHOICES} onChange={(u) => setSignature(meterOf(song)[0], Number(u))} />
            </span>
            <span className="studio-readout-dot" aria-hidden="true">·</span>
            <Select label="Key" hideLabel quiet value={song.key} choices={KEY_CHOICES} onChange={(key) => change((s) => { s.key = key; }, 'key')} />
          </span>
  );
  const tapTempo = <TapTempo icon={TOOL_ICONS.tap} onTempo={(bpm) => change((s) => { s.tempo = Math.round(bpm); }, 'tempo')} min={30} max={300} />;
  const keyboardTitle = keyboard ? `Playing from the computer keyboard: A S D F… from C${keyOctave}, velocity ${keyVelocity} (Z X octave, C V velocity)` : 'Play notes from the computer keyboard';
  const keysAt = keyboard && <span className="studio-keys-at" title="Note and velocity: the note held, else the one A plays. Z and X change octave, C and V velocity"><Readout label="Note and velocity" width={7} formats={[{ name: 'Note', text: `${heldName ?? `C${keyOctave}`} ${keyVelocity}` }]} /></span>;
  const toggleKeyboard = () => { setKeyboard((on) => !on); page.current?.focus(); };
  const sessionRecordTitle = sessionTake ? (sessionTake.overdub ? 'Overdubbing: press to go back to playback' : 'Recording a new clip: press to loop what you played') : 'Session record: record a new clip on the chosen track, or play over the clip it plays';
  const playOrStop = () => { if (playing) stop(); else start(); };
  return {
    mixerPanel, groovePanel, midiMapPanel, libraryPanel, wordsPanel, detailPanel, readouts, tapTempo, keyboardTitle,
    keysAt, toggleKeyboard, sessionRecordTitle, playOrStop,
  };
}

export type WithEditorPanels = WithSoundDrops & ReturnType<typeof editorPanels>;

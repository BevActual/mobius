/** Pictures, film, sound and drawing. */
import type { MobiusBridge } from '../ipc';
import type { NoteAttachment, NotesFailure } from './notes';
import type { DeviceSoundStatus, SpeakTune } from './voice';

/** What a plug-in's own window tells the device (docs/design/plugins.md, step 4). */
export type PluginWindowNote = { fx: string; event: 'param'; id: number; value: number } | { fx: string; event: 'dirty' | 'closed' };

/** What an MP4 film is made with: an even size up to 4096, 1 to 120 frames a second, and sound at 44100 or 48000 a
 * second in 1 or 2 channels (0 channels: no sound). */
/** A circuit's board as the window draws it, in millimeters, y down (crates/mobius-circuit/src/board). `board` is what the file should hold. */
export interface CircuitBoardLook {
  board: Record<string, unknown>; changed: boolean; size: [number, number]; corner: number; screws: [number, number][]; screw: number;
  /** Pads and body lie round the part's own middle, before it is turned; what is printed lies on the board. */
  parts: { id: string; at: [number, number]; turn: 0 | 90 | 180 | 270; package: string; words: string; flat: boolean; round: boolean; body: [[number, number], [number, number]]; packages: { id: string; words: string }[]; pads: { /** As the package counts it. */ number: string; at: [number, number]; size: [number, number]; round: boolean; drill: number; net: string | null; name: string }[]; print: [number, number][][]; /** How many of `print` are its outline and marks; its name's strokes follow. */ marks: number; /** Where its name is, when there was room for it. */ title: { at: [number, number]; high: number; up: boolean } | null }[];
  tracks: { net: string; back: boolean; width: number; points: [number, number][] }[]; vias: { net: string; at: [number, number] }[]; via: [number, number]; words: [number, number][][];
  /** The ground over the back: lines from x to x at a height, and what joins its legs to it. */
  pour: { width: number; net: string | null; runs: [number, number, number][]; spokes: [[number, number], [number, number]][] };
  missing: { from: [number, number]; to: [number, number]; net: string }[]; problems: CircuitProblem[]; ready: { says: string; ok: boolean }[];
}
/** What a check of a circuit found: where, what to say, and whether it cannot work like this. */
export interface CircuitProblem { part?: string | null; wire?: string | null; joint?: string | null; says: string; stops?: boolean }
export interface Mp4Shape {
  width: number;
  height: number;
  fps: number;
  sampleRate: number;
  channels: number;
  /** 'h264': the window encodes the picture itself (WebCodecs VideoEncoder, `avc: { format: 'annexb' }`) and sends each chunk with `coded`. */
  video?: 'h264';
}
/** A refused notes call. `conflict` means the page changed elsewhere (the assistant) since it was read. */
/** Where Music's engine is playing, and the levels, left and right in dB, by track id then `master`. */
/** A recorded take: its file (relative to the song's folder), the beat it starts on, how far into the file that beat
 *  is (the input and output latency, taken off as Live does), its length, and whether the disk fell behind. */
export interface MusicTake {
  track: string;
  file: string;
  start: number;
  offset: number;
  seconds: number;
  lost: boolean;
}

export interface MusicPosition {
  playing: boolean;
  /** A note preview, a key played or a count-in is sounding. Stopped, `meters` then holds `master` and the track the notes are on. Missing from older shells. */
  sounding?: boolean;
  beat: number;
  meters: Record<string, [number, number]>;
  /** While `watch` has an effect open and it plays: each of its parts' level in dB (RMS, silence at -90), keyed
   * `track/fx/part`. An LFO's and the output's are left out. While `meterChain` has a track: the peak between its
   * devices in dB, `track/@chain/@in` coming into its effects and `track/@chain/<fx id>` after each. Missing from older shells. */
  levels?: Record<string, number>;
  /** In the Session view: each track's slot playing (null for none) since `start`, and the launch waiting for the next bar. */
  session?: Record<string, { slot: number | null; start: number | null; queued: number | 'stop' | null }>;
}

/** A file Media found in its folders, with what its own tags say (see apps/desktop/src/apps/media/media-format.ts). */
export interface MediaFound {
  key: string;
  kind: 'video' | 'audio';
  size: number;
  modified: number;
  title?: string;
  artist?: string;
  albumArtist?: string;
  album?: string;
  track?: number;
  disc?: number;
  year?: number;
  genre?: string;
  show?: string;
  cover?: boolean;
  duration?: number;
}
/** One view of a CAD drawing: its lines (x y pairs on the page, in mm, y up), seen or hidden, and its box. */
export interface CadDrawingView { lines: { hidden: boolean; points: number[] }[]; min: [number, number]; max: [number, number] }
export interface CadDrawingData {
  views: { front: CadDrawingView; top: CadDrawingView; right: CadDrawingView; iso: CadDrawingView };
  /** The part's width (x), depth (y) and height (z). */
  size: [number, number, number];
  problems: { id: string; problem: string }[];
}
/** A solid in a STEP file: its name there, its box in the file’s own place in mm, and why it cannot be used when the file does not close it. */
export interface CadStepSolid { name: string; min: [number, number, number]; max: [number, number, number]; volume: number; problem?: string | null }
/** Toolpaths to mill a part: the moves as base64 (x, y, z and 0 through the air or 1 cutting), the block's corners, where the machine's zero is, what each stretch does, the tools as they run, what to know, and the G-code files. */
export interface CadMillData {
  moves: string; min: [number, number, number]; max: [number, number, number]; zero: [number, number, number]; notes: string[];
  tools: { name: string; drill: boolean; d: number; rpm: number; feed: number; deep: number }[];
  ops: { says: string; tool: number; first: number; count: number; minutes: number }[];
  files: { name: string; text: string }[];
}
/** A part's stress check: its surface as base64 (corners and triangles), at each corner the stress in MPa and the move in mm; the highest stress and where, the furthest move, and how many times the load bends it for good. */
export interface CadStressData { positions: string; triangles: string; stress: string; moved: string; most: number; mostAt: [number, number, number]; furthest: number; safety: number }
export interface CadMeshData { positions: string; triangles: string; volume: number; min: number[]; max: number[]; problems: { id: string; problem: string }[]; /** Separate pieces. */ pieces?: number; /** mm² facing down steeper than 45° above the floor. */ overhang?: number; /** mm² flat on the floor. */ base?: number; /** An assembly's components: each one's triangles (the first one's number, and how many), volume and box. */ components?: { id: string; first: number; count: number; volume: number; min: number[]; max: number[] }[] }
/** A Code project's file or folder, as a path inside the project, folders first. */
/** A photo in an album: `path` is `album/name`; `edited` when it has edits beside it. */
export interface PhotoInfo { path: string; name: string; modified: number; edited: boolean; /** Stars, 1 to 5, when it has any. */ rating?: number; flag?: 'pick' | 'reject'; /** Its colour label, when it has one. */ label?: 'red' | 'yellow' | 'green' | 'blue' | 'purple'; /** Its keywords, when it has any. */ keywords?: string[]; /** The names of the people in it, when any are named. */ people?: string[]; /** When it was taken, from its EXIF (`2025-07-14T18:22:05`, the camera's clock), when it says. */ taken?: string; /** A copy of a photo (`album/photo.jpg~1`): its number. Its name says so, as `photo.jpg (copy 1)`. */ copy?: number }
/** A Paint picture in the list: its name (the file is `canvas/<name>.ora`), size and when it last changed. */
export interface PaintInfo { name: string; modified: number; width: number | null; height: number | null; /** An animation's length in seconds; not there for a still picture. */ animation?: number; /** It has a sound under it. */ sound?: boolean }
/** A sound under an animation: the frame it starts on, how many seconds into itself, and how loud (0 to 1). */
export interface PaintSoundData { id: string; name: string; file: string; at: number; from: number; volume: number; muted?: boolean; beats?: boolean; /** What is said in it, a phrase at a time: seconds from, to, and the words. */ said?: [from: number, to: number, words: string][] | null; /** How large the file's copy is. */ bytes?: number | null; /** Its bytes, base64, sent when the file doesn't have them yet. */ data?: string }
/** A sound as it was heard: heights 0 to 100, `rate` of them a second, and the seconds its beats and the first beat of each bar fall on. */
export interface PaintHeard { seconds: number; rate: number; heights: number[]; beats: number[]; bars: number[]; voice: boolean }
/** One layer as kept: `data` is its PNG as base64. Blend modes are the canvas's own words (`src-over`, `multiply`, …). */
export interface PaintLayerData { name: string; x: number; y: number; opacity: number; visible: boolean; locked?: boolean; blend: string; data: string; /** A layer mask: its alpha is how much of the layer shows (Mobius's own; other apps ignore it). */ mask?: string; maskOff?: boolean; /** A text layer's words and style, as JSON (Mobius's own). */ text?: string; /** An adjustment layer's settings, as JSON (Mobius's own). */ adjust?: string; /** Clipped to the layer below it (Mobius's own). */ clip?: boolean; /** Added by Mobius and not kept yet, shown dashed: the same token for the layers of one change (Mobius's own). */ proposed?: string; /** A drop shadow and outline, as JSON (Mobius's own). */ style?: string; /** The group it is in (an OpenRaster nested stack): layers next to each other with the same id are one group. */ group?: { id: string; name: string; visible: boolean; opacity: number; closed?: boolean }; /** The reference layer: the paint bucket and magic wand read its lines (Mobius's own). */ reference?: boolean; /** In an animation, when this drawing shows: its first frame (from 1) and how many it is held for (Mobius's own). A layer without it shows on every frame. */ cel?: { at: number; hold: number }; /** What a drawing's pixels are made of, its lines and filled areas, as JSON (Paint's paint-marks.ts). */ marks?: string; /** The place in the list of the layer that is the same drawing, on other frames: this one's `data` is then empty. */ same?: number; /** Which mouth it is, for mouths that follow a voice (Paint's paint-mouths.ts); one without a `cel` is the mouth as it was drawn. */ pose?: string }
/** A picture to keep: its layers top first, and the picture flattened and small (base64 PNGs). */
export interface PaintDoc { sounds?: PaintSoundData[]; width: number; height: number; layers: PaintLayerData[]; merged?: string; thumbnail?: string; /** The photo it came from (Edit in Paint), and where it was last saved back. */ source?: string; savedTo?: string; /** The animation's settings, as JSON (paint-animation.ts). */ animation?: string }
export interface PaintContent { sounds?: PaintSoundData[]; name: string; width: number; height: number; modified: number; layers: PaintLayerData[]; source?: string; savedTo?: string; animation?: string }
export interface PhotoAlbum { name: string; photos: PhotoInfo[] }
/** What a photo's camera wrote in it (EXIF): each only when it is there. `exposure` is in seconds, `focal` in mm. */
export interface CameraInfo { taken?: string; camera?: string; lens?: string; fNumber?: number; exposure?: number; iso?: number; focal?: number }
export interface PhotoContent { path: string; /** The picture; for a raw camera file, a JPEG made from it (the file is never changed). */ dataUrl: string; /** A raw camera file. */ raw?: boolean; edits: string | null; modified: number; editsModified: number | null; info?: CameraInfo }
export interface PhotosChanged { path: string | null; by: 'person' | 'assistant' | 'another app' | 'undo' }
/** A Video project: its clips (footage, never changed) and whether it has a cut yet. */
export interface VideoProject { name: string; clips: { name: string; bytes: number; kind: 'video' | 'audio'; /** How long it plays, read from its header; null when unknown (WebM and MP3 for now). */ durationMs?: number | null }[]; hasCut: boolean }
/** What a shot is to be. `first` and `last` are the pictures it starts and ends on, as `data:` addresses. */
export interface ShotAsk { words: string; seconds: number; shape: string; sound: boolean; first?: string; last?: string }
/** A shot asked for: being made, made (its `clip` is with the footage) or failed. Costs are in US dollars; `cost` only when the service said. */
export interface ShotTake { id: string; state: 'making' | 'made' | 'failed'; words: string; label: string; service: string; model: string; seconds: number; shape: string; sound: boolean; about: number; at: number; clip?: string; cost?: number | null; message?: string; /** Kept in the film, so no longer one to choose from. */ kept?: boolean; /** The 3D scene it was made from, and the camera's id there. */ from?: { scene: string; camera: string } }
/** A 3D model asked for from pictures: being made on this computer, made (its `clip`, a `.glb`, is with the scene's files) or failed. `words` is its name. */
export interface ModelTake { kind: 'model'; id: string; state: 'making' | 'made' | 'failed'; words: string; label: string; detail: string; few: boolean; bones: boolean; at: number; clip?: string; message?: string }
/**
 * A whole film from one ask: what each part would be, for the person to look over before anything is made or spent
 * (crates/mobius-host/src/apps/video/film_plan.rs). Shots come in the film's order, then the song, what is read and the sounds.
 */
export interface FilmPlan {
  version: 1;
  /** When it was planned, in milliseconds. */
  at: number;
  state: 'plan' | 'making' | 'made' | 'left';
  says: string;
  shape?: '16:9' | '9:16' | '1:1';
  parts: FilmPart[];
  /** The cut as it was before the film was put in its place, to go back to. Null when there was none. */
  before?: string | null;
}
export interface FilmPart {
  id: string;
  kind: 'footage' | 'title' | 'new' | 'scene' | 'animation' | 'picture' | 'song' | 'line' | 'sound';
  name: string;
  /** How long it lasts in the film; left out for a scene or an animation, which last as long as they are. */
  seconds?: number;
  clip?: string; in?: number; title?: string; color?: string; words?: string; joins?: boolean;
  /** A scene, animation or picture, by its path in the workspace. */
  file?: string;
  /** A scene made real by a video model rather than shown as it is. */
  real?: boolean;
  lyrics?: string; text?: string;
  /** Where in the film a line or a sound starts, in seconds. */
  at?: number;
  /** Left out by the person. */
  out?: boolean;
  state?: 'waiting' | 'making' | 'made' | 'failed';
  /** The shot being made for it (`takes`), so it is found again after Mobius was closed. */
  take?: string;
  cost?: number; message?: string;
  /** The song in Music it is, by its page. */
  song?: string;
}
export interface VideoChanged { project: string | null; by: 'person' | 'assistant' | 'another app' | 'undo' }

/** What the bridge does for this area (a part of `MobiusBridge`). */
export interface MediaBridge {
  /**
   * MP4 films (H.264 picture, AAC sound) made by the system's own encoders: Windows' Media Foundation for now
   * (docs/design/mp4-export.md). The window draws each frame and mixes the sound and hands them over in order; `frame`
   * and `sound` wait while the encoder is behind. Elsewhere `open` says it is not available here.
   */
  mp4?: {
    open(shape: Mp4Shape): Promise<{ ok: true; id: number } | { ok: false; message: string }>;
    /** The picture as a JPEG of the film's size, `atUs` microseconds into the film. */
    frame(id: number, atUs: number, jpeg: Uint8Array): Promise<void>;
    /** A frame already encoded as H.264 (Annex B), for a film opened with `video: 'h264'`. The first is a key frame with its SPS and PPS. */
    coded(id: number, atUs: number, key: boolean, h264: Uint8Array): Promise<void>;
    /** Interleaved 16-bit little-endian PCM at the film's rate, starting `atUs` microseconds in. */
    sound(id: number, atUs: number, pcm: Uint8Array): Promise<void>;
    /** Closes the film and gives it back as bytes, to save where the app keeps its exports. */
    finish(id: number): Promise<Uint8Array>;
    cancel(id: number): Promise<void>;
  };
  /** The Slides app: decks kept like notes, as Markdown in `slides/<folder>/<deck>.md`. Only the Tauri shell has it. */
  slides?: NonNullable<MobiusBridge['notes']>;
  /** The Video app: projects in `video/`, each with its clips and `cut.json`. Only the Tauri shell has it. */
  video?: {
    projects(): Promise<VideoProject[] | NotesFailure>;
    createProject(name: string): Promise<{ name: string } | NotesFailure>;
    readCut(project: string): Promise<{ project: string; text: string | null; modified: number | null } | NotesFailure>;
    /** Refused with `conflict` when the cut changed since `base` (null: there was none). */
    saveCut(project: string, text: string, base: number | null): Promise<{ project: string; modified: number } | NotesFailure>;
    addClip(project: string, name: string, data: string): Promise<{ project: string; clip: string } | NotesFailure>;
    /** Asks the video model chosen for a shot. It is made over a minute or more, also while Mobius is closed: `takes` and `onShots` say how it goes. */
    makeShot?(project: string, ask: ShotAsk): Promise<{ ok: true; take: ShotTake } | NotesFailure>;
    /** The shots made for the project, the newest first. */
    takes?(project: string): Promise<{ ok: true; takes: ShotTake[] } | NotesFailure>;
    keepTake?(project: string, id: string): Promise<{ ok: true } | NotesFailure>;
    /** Takes one off the list, its clip out of the footage into the project's `Discarded` folder. */
    forgetTake?(project: string, id: string): Promise<{ ok: true } | NotesFailure>;
    onShots?(listener: (change: { project: string }) => void): () => void;
    /** The film Mobius planned for the project, if any, and the person's changes to it. */
    plan?(project: string): Promise<{ ok: true; plan: FilmPlan | null } | NotesFailure>;
    savePlan?(project: string, plan: FilmPlan): Promise<{ ok: true } | NotesFailure>;
    onPlan?(listener: (change: { project: string }) => void): () => void;
    /** A sound made on this computer from words, put with the footage. */
    makeSound?(project: string, ask: { prompt: string; seconds: number; takes: number; seed: number }): Promise<{ ok: true; clip: string } | NotesFailure>;
    /** A sound of a Music song (`file` as in its Samples), copied to the footage. */
    bringSong?(project: string, song: string, file: string): Promise<{ ok: true; clip: string } | NotesFailure>;
    showFolder(project: string): Promise<{ ok: true } | NotesFailure>;
    /** A film made from the cut (base64 MP4 or WebM), saved in the project's `Exports` folder under a fresh name. */
    saveExport(project: string, name: string, data: string): Promise<{ project: string; file: string } | NotesFailure>;
    /** Opens the project's `Exports` folder. */
    showExports(project: string): Promise<{ ok: true } | NotesFailure>;
    /** A clip's sound as a waveform for the timeline: the lowest and highest sample over each `per` frames. */
    peaks?(project: string, clip: string): Promise<{ ok: true; rate: number; frames: number; per: number; peaks: [number, number][] } | NotesFailure>;
    /** What is said in the project's clips, as kept before (film-words.ts); `text` is null when nobody has listened yet. */
    readWords?(project: string): Promise<{ project: string; text: string | null } | NotesFailure>;
    saveWords?(project: string, text: string): Promise<{ project: string } | NotesFailure>;
    /** Where someone may be speaking between `from` and `to` seconds of a clip, in the clip's own time. `phrases` ends a
     *  stretch at every pause; without it, those close together are one. */
    spoken?(project: string, clip: string, from: number, to: number, phrases?: boolean): Promise<{ ok: true; stretches: [number, number][] } | NotesFailure>;
    /**
     * That part of a clip written down by the listener chosen in Settings. `segments` are timed from `from`; a listener
     * that gives no times gives only `text`. `setup`: nobody is chosen to listen, or what was chosen isn't set up.
     */
    writeDown?(project: string, clip: string, from: number, to: number): Promise<{ ok: true; text: string; segments?: { start: number; end: number; text: string }[] } | { ok: false; error?: string; message?: string; setup?: boolean }>;
    /** Lets go of the clip's sound once its words are written down, or writing them was stopped. */
    doneListening?(): Promise<{ ok: true }>;
    /**
     * Opens a clip in the computer's own player, for one this window cannot play (an H.264 film where the window has no
     * decoder for it). `project` and `clip` as the `media` address takes them: a project's clip, `@slides` + "deck\nlink",
     * or `@media` + a library key. Only sound and film files open.
     */
    openElsewhere?(project: string, clip: string): Promise<{ ok: true } | { ok: false; message: string }>;
    onChanged(listener: (change: VideoChanged) => void): () => void;
  };
  /** The Paint app (docs/design/paint.md): pictures made of layers, kept as OpenRaster files in `canvas/`. */
  paint?: {
    list(): Promise<PaintInfo[] | NotesFailure>;
    /** A name no picture has yet: `name`, or `name 2` and so on. */
    freshName(name: string): Promise<{ name: string } | NotesFailure>;
    read(name: string): Promise<PaintContent | NotesFailure>;
    /** A sound file (`data` base64) as it is heard, for the timeline. */
    hear?(file: string, data: string): Promise<PaintHeard | NotesFailure>;
    /** Sound `id` of a picture's animation: its bytes (base64), and as it is heard. */
    sound?(name: string, id: string): Promise<(PaintHeard & { data: string }) | NotesFailure>;
    /** Where someone speaks in it, between two seconds of it, and what is said there, by the listener chosen in Settings. */
    spoken?(name: string, id: string, from: number, to: number): Promise<{ ok: true; stretches: [number, number][] } | NotesFailure>;
    writeDown?: NonNullable<MediaBridge['video']>['writeDown'];
    doneListening?(): Promise<{ ok: boolean }>;
    /** Its bytes alone. */
    soundData?(name: string, id: string): Promise<{ data: string } | NotesFailure>;
    /** The picture small, as base64 PNG. */
    thumbnail(name: string): Promise<{ data: string } | NotesFailure>;
    /** Refused with `conflict` when the file changed since `base` (null: a new picture). */
    save(name: string, doc: PaintDoc, base: number | null): Promise<{ name: string; modified: number } | NotesFailure>;
    rename(name: string, to: string): Promise<{ name: string } | NotesFailure>;
    /** To the deleted pictures (`canvas/.deleted/`); `recover` puts it back. */
    delete(name: string): Promise<{ ok: true } | NotesFailure>;
    recover(name: string): Promise<{ name: string } | NotesFailure>;
    /** The picture flattened (`file` is its name with the format's ending, `data` base64), kept in Photo's Paint album. */
    export(file: string, data: string): Promise<{ path: string } | NotesFailure>;
    /** The picture as a Photoshop file (`data` base64), saved as `Exports/<name>.psd` in the workspace, never over a file there. */
    exportPsd?(name: string, data: string): Promise<{ path: string } | NotesFailure>;
    /** The picture flattened (base64) as a file in the workspace's Exports. */
    exportImage?(name: string, ext: 'png' | 'jpg' | 'webp', data: string): Promise<{ path: string } | NotesFailure>;
    /** Edit in Paint: the picture flattened (base64 PNG), kept beside photo `source` as `<name>-edit.png`, over `previous` (the one saved before) when that is still there. */
    saveBack(source: string, previous: string | null, data: string): Promise<{ path: string } | NotesFailure>;
    /** A picture changed outside Paint: Mobius added layers to it (canvas.add_layers). */
    onChanged?(listener: (change: { /** None when it is not said which: an open picture stays as it is, and the list is read again. */ name: string | null; /** The token its new layers are marked with. */ token?: string | null; by: string }) => void): () => void;
  };
  /** The Photo app: albums in `photos/`, each photo's edits beside it as `<photo>.edits.json`. Only the Tauri shell has it. */
  photos?: {
    albums(): Promise<PhotoAlbum[] | NotesFailure>;
    createAlbum(name: string): Promise<{ name: string } | NotesFailure>;
    /** `small` (a thumbnail) lets a raw camera file show the JPEG embedded in it, which is quick. */
    read(path: string, small?: boolean): Promise<PhotoContent | NotesFailure>;
    /** Refused with `conflict` when the edits changed since `base` (null: there were none). */
    saveEdits(path: string, text: string, base: number | null): Promise<{ path: string; editsModified: number } | NotesFailure>;
    /** `data` is the picture as base64. */
    add(album: string, name: string, data: string): Promise<{ path: string } | NotesFailure>;
    /** Generative fill: `picture`, `mask` (see-through where it may change) and `marked` (that part white on black) are
     *  PNGs as base64, sent with `prompt` to the image model chosen in Settings, AI model, Pictures; `data` is its picture. */
    fill?(picture: string, mask: string, marked: string, prompt: string): Promise<{ ok: true; data: string } | NotesFailure>;
    /** Makes one picture from words with the image model chosen in Settings, AI model, Pictures, working from the pictures
     *  given (`data:` addresses), and keeps it in the album Made by Mobius with its words and `cost` (US dollars, null
     *  when the service did not say) in its edits file. Ask several times at once for several. */
    make?(prompt: string, shape: 'square' | 'wide' | 'tall', from: string[]): Promise<{ ok: true; path: string; cost: number | null } | NotesFailure>;
    /** Keeps a picture made for a photo in `album` (a fill) in the album's hidden layers folder; `file` is how the
     *  photo's edits place it (`.layers/<name>`), `path` is where it is (`album/.layers/<name>`). */
    addLayer?(album: string, name: string, data: string): Promise<{ path: string; file: string } | NotesFailure>;
    /** Deletes a layer that was not kept (`album/.layers/<name>`). */
    deleteLayer?(path: string): Promise<{ path: string } | NotesFailure>;
    /** People: the faces in a picture sent as RGB bytes (base64, `width` × `height`, each at most 640), found on this
     *  computer by the built-in face model. Boxes are on that picture, 0 to 1, surest first. */
    faces?(rgb: string, width: number, height: number): Promise<{ ok: true; faces: { x: number; y: number; w: number; h: number; score: number }[] } | NotesFailure>;
    /** Select subject: where the main subject of a picture sent as RGB bytes (base64, `width` × `height`, each at most
     *  640) is, found on this computer by the built-in model: one byte a pixel (0 none, 255 all), base64, row by row. */
    subject?(rgb: string, width: number, height: number): Promise<{ ok: true; mask: string } | NotesFailure>;
    /** The person's own filters, kept in Photos' hidden `.presets` folder: each file and its look (an adjustment's
     *  name, amounts, `mix` and `curve`, as written in the edits, with no id or area). */
    presets?(): Promise<{ ok: true; presets: { file: string; look: Record<string, unknown> }[] } | NotesFailure>;
    /** Keeps a look (JSON text, with a name) as a filter: `<name>.json`, or with a number when that is taken. */
    savePreset?(text: string): Promise<{ file: string; look: Record<string, unknown> } | NotesFailure>;
    removePreset?(file: string): Promise<{ file: string } | NotesFailure>;
    /** The person's smart albums: the text of the hidden `photos/.smart.json` (`[]` when there are none). */
    smartAlbums?(): Promise<{ text: string } | NotesFailure>;
    /** Keeps the smart albums, the whole list as JSON text. */
    saveSmartAlbums?(text: string): Promise<{ saved: true } | NotesFailure>;
    /** Saves a picture made from photo `path` beside it as `<name> edited.<ext>` (`ext` jpg, the default, png or webp). */
    export(path: string, data: string, ext?: 'jpg' | 'png' | 'webp'): Promise<{ path: string } | NotesFailure>;
    /** The folder on this computer exported photos can go to, once the person has chosen one. */
    exportFolder?(): Promise<{ folder: string | null } | NotesFailure>;
    /** Asks the person for that folder and keeps it; null when they cancel. */
    chooseExportFolder?(): Promise<{ folder: string | null } | NotesFailure>;
    /** Saves a picture made from photo `path` in that folder, as `export` names it; `file` is its name there. */
    exportToFolder?(path: string, data: string, ext?: 'jpg' | 'png' | 'webp'): Promise<{ file: string } | NotesFailure>;
    /** Keeps a picture made from photo `path` for a new email; `file` is what `emailFile` takes. */
    exportToSend?(path: string, data: string, ext?: 'jpg' | 'png' | 'webp'): Promise<{ file: string } | NotesFailure>;
    /** Renames a photo in its album (its edits go with it); a name already taken gets a number. */
    rename(path: string, name: string): Promise<{ path: string } | NotesFailure>;
    /** Moves a photo and its edits into another album. */
    move(path: string, album: string): Promise<{ path: string } | NotesFailure>;
    /** Makes a copy of a photo (Lightroom's virtual copy): the same picture with edits of its own, starting as the
     *  photo's are, at `album/photo.jpg~N`. A copy is renamed and moved with its photo; deleted, it waits in Recently
     *  Deleted as a photo of its own. */
    duplicate?(path: string): Promise<{ path: string } | NotesFailure>;
    /** Moves a photo and its edits to Recently Deleted; `deleted` is its path there. */
    delete(path: string): Promise<{ path: string; deleted: string } | NotesFailure>;
    /** What is in Recently Deleted, each photo with the album it came from (paths are within Recently Deleted). */
    deleted(): Promise<(PhotoInfo & { album: string })[] | NotesFailure>;
    readDeleted(path: string): Promise<PhotoContent | NotesFailure>;
    /** Puts a photo back in its album, making the album again if it has gone. */
    recover(path: string): Promise<{ path: string } | NotesFailure>;
    /** Deletes everything in Recently Deleted for good. */
    emptyDeleted(): Promise<{ emptied: true } | NotesFailure>;
    renameAlbum(album: string, name: string): Promise<{ name: string } | NotesFailure>;
    /** Its photos go to Recently Deleted; refused when it holds other files. */
    deleteAlbum(album: string): Promise<{ name: string; deleted: number } | NotesFailure>;
    onChanged(listener: (change: PhotosChanged) => void): () => void;
  };
  /** The Studio app: songs kept like notes, as JSON in `studio/<folder>/<song>.json`. Only the Tauri shell has it. */
  songs?: NonNullable<MobiusBridge['notes']> & {
    /** Save a song rendered in the window (WAV, base64, up to 64 MB) in the workspace's `Exports` folder, never over a
     *  file there: `saved` is where it went (`Exports/<name>`). */
    saveExport?(path: string, name: string, base64: string): Promise<{ path: string; saved: string; name: string } | NotesFailure>;
    /** Open the workspace's `Exports` folder in the system's file manager. */
    showExports?(): Promise<{ ok: true } | NotesFailure>;
    /** Music's library of Workbench devices, `studio/Devices/<name>.json`, newest first: each file's JSON, or why not. */
    devices?(): Promise<{ ok: true; devices: { file: string; modified: number; device?: unknown; error?: string }[] } | NotesFailure>;
    /** Keep a device (its JSON) in the library under its name, or its name with a number when that is taken. */
    saveDevice?(text: string): Promise<{ ok: true; file: string; saved: string } | NotesFailure>;
    /** Take a device out of the library, by its file's name. */
    removeDevice?(file: string): Promise<{ ok: true } | NotesFailure>;
  };
  /** Music's own sound engine, playing through the computer's sound output (Windows for now). Only the Tauri shell
   *  has it; without it Music plays in the window. Each call answers `{ ok: false, message }` when it can't. */
  music?: {
    /** Open the sound output if it isn't yet, and say which one it is. */
    /** `silent` when there is no sound output: the engine still plays (and keeps time), unheard. */
    engine(): Promise<{ ok: true; device: string; silent?: boolean; sampleRate: number; latencyMs: number } | NotesFailure>;
    /** Take the song file (version 1 or 2) the window has open; while playing, it goes on with the change. With the song's
     *  page `path`, its audio clips' files are read from the song's folder; any it cannot read are in `missing`. */
    load(song: unknown, path?: string | null): Promise<{ ok: true; missing?: string[] } | NotesFailure>;
    /** Play from a beat, or from where the playhead was left; round `loop` (beats) if given, with the metronome if `click`. */
    play(fromBeat?: number, loop?: { start: number; end: number } | null, click?: boolean): Promise<{ ok: true; beat: number } | NotesFailure>;
    /** Play the Session view from the first beat; `launches` (track id to slot, or null) start at once. */
    playSession?(click?: boolean, launches?: Record<string, number | null>): Promise<{ ok: true } | NotesFailure>;
    /** What a hand does to everything heard: the pads held (`close`, `stutter`, `echo`, `out`, `slow`, `lift`) and where on Move it is (x darker -1 to brighter 1, y room 0 to 1). */
    hand?(held: string[], x: number, y: number): Promise<{ ok: true } | { ok: false; message: string }>;
    /** Start a track's clip in `slot` (or stop it, with null) at the next bar line. */
    launch?(trackId: string, slot: number | null): Promise<{ ok: true } | NotesFailure>;
    /**
     * Sound a note of a track of the loaded song at once, playing or not (a key pressed, a note put in): `seconds` long
     * (0.35). Given a sound instead of a track id (the Library's preview), that sound is heard on no track.
     */
    preview?(trackId: string | { instrument: string; sound?: unknown; kit?: unknown }, pitch: number, velocity?: number, seconds?: number): Promise<{ ok: true } | NotesFailure>;
    /** A count-in: `beats` ticks at the song's tempo (or `tempo`), a high one first, from 50 ms on; null cuts one short. */
    countIn?(beats: number | null, tempo?: number): Promise<{ ok: true } | NotesFailure>;
    /** The MIDI keyboards the computer has, and the one listened to (null for none). */
    midiInputs?(): Promise<{ ok: true; inputs: string[]; listening: string | null } | NotesFailure>;
    /** Listen to the MIDI keyboard called `input` (or to none, with null): it plays the armed track. */
    listen?(input: string | null): Promise<{ ok: true; listening: string | null } | NotesFailure>;
    /** The track of the loaded song a keyboard plays (or none, with null). */
    arm?(trackId: string | null): Promise<{ ok: true } | NotesFailure>;
    /** The audio tracks armed to record their inputs (none closes the input). Each is heard from the channels it picks
     *  (Live's Auto monitoring): `input` is the input's name, or null with `inputProblem` saying why; `channels` how
     *  many it gives. */
    armInputs?(trackIds: string[]): Promise<{ ok: true; input?: string | null; inputProblem?: string; channels?: number } | NotesFailure>;
    /** Record each armed audio track's input while the song plays (true; only `trackIds` of them when given), or end
     *  the takes (false; Stop ends them too). Each take is saved in the song's Samples/Recorded folder and announced
     *  with onTake. */
    record?(on: boolean, trackIds?: string[]): Promise<{ ok: true; file?: string; take?: MusicTake | null; takes?: MusicTake[] } | NotesFailure>;
    /** The computer's sound inputs to record from, and the one chosen (null for the default). */
    inputs?(): Promise<{ ok: true; inputs: { name: string; channels: number }[]; using: string | null } | NotesFailure>;
    /** Record from the input called `name`, or the computer's default with null; the armed audio tracks switch at
     *  once and it answers as `armInputs` does. */
    useInput?(name: string | null): Promise<{ ok: true; input?: string | null; inputProblem?: string; channels?: number } | NotesFailure>;
    /** An audio file's waveform (`file` relative to the folder of the song at page `path`): the lowest and highest
     *  sample over each `per` frames (default 256; more when the file would give over 100,000 points). */
    /**
     * The notes sung or played in an audio file of the song at `path`, one at a time (the pitch editor): each note's start
     * and end in seconds of the file, its pitch as a MIDI note with fractions and its level in dBFS, and the pitch line
     * (a reading every `hop` seconds, null where nothing sounds).
     */
    pitchNotes?(path: string, file: string): Promise<{ ok: true; hop: number; curve: (number | null)[]; notes: { start: number; end: number; pitch: number; level: number }[] } | NotesFailure>;
    /** The notes heard in a sound, chords included (Basic Pitch): seconds into the file, MIDI pitch, loudness 0 to 1. */
    heardNotes?(path: string, file: string): Promise<{ ok: true; notes: { start: number; end: number; pitch: number; velocity: number }[] } | NotesFailure>;
    peaks?(path: string, file: string, per?: number): Promise<{ ok: true; rate: number; frames: number; per: number; peaks: [number, number][] } | NotesFailure>;
    /** Saves a sound brought to the song at `path` (a WAV, as base64) in its Samples folder, under `name` made safe
     *  and numbered if taken; `file` is relative to the song's folder, for a sampler or pad to name. */
    importSample?(path: string, name: string, base64: string): Promise<{ ok: true; file: string } | NotesFailure>;
    /** The WAV files in the song's Samples folder, Recorded included, relative to the song's folder. */
    samples?(path: string): Promise<{ ok: true; files: string[] } | NotesFailure>;
    /** A take has been saved: add it as an audio clip on its track. */
    onTake?(listener: (take: MusicTake) => void): () => void;
    /** A key pressed on the armed track, held until it is pressed again with velocity 0 (lifted). */
    press?(pitch: number, velocity: number): Promise<{ ok: true } | NotesFailure>;
    /** Listen to one effect's parts while playing, for the Workbench's cables (position `levels`), or to none. */
    watch?(trackId: string | null, fxId: string | null): Promise<{ ok: true } | NotesFailure>;
    /** Measure the level between one track's devices while playing (position `levels`), or no track's. */
    meterChain?(trackId: string | null): Promise<{ ok: true } | NotesFailure>;
    stop(): Promise<{ ok: true } | NotesFailure>;
    /** Move the playhead: playing goes on from there, stopped starts there next. */
    seek(beat: number): Promise<{ ok: true; beat: number } | NotesFailure>;
    /** Render a song (or the loaded one) to WAV in `Exports`, as `songs.saveExport` saves. The file is 32-bit float, so
     *  nothing is clipped; `peakDb` is its loudest sample and `over` how many samples pass 0 dBFS. */
    /** `format`: `wav32` (the default), `wav24`, `wav16`, `flac24`, `flac16`, `mp3` (320 kbps) or `mp3-192`; 16 and 24-bit are dithered once. */
    render(path: string, name: string, song?: unknown, format?: string, /** For a game: a loop that goes round with no gap, or one short sound with no silence round it. */ shape?: 'loop' | 'once'): Promise<{ path: string; saved: string; name: string; peakDb?: number; over?: number; clipped?: boolean } | NotesFailure>;
    /** Freezes a track (Live 12 manual, 38.1.4): renders its instrument, clips and effects into the song's
     *  Samples/Processed/Freeze folder; set the track's `frozen: { file }` to play that in their place. */
    freeze?(path: string, trackId: string, song?: unknown): Promise<{ ok: true; file: string; /** How long the file is, in seconds. */ seconds?: number } | NotesFailure>;
    /** Each heard track, each return and Main as its own 32-bit float WAV, the same length, in a new folder
     *  `Exports/<name> stems` (Live's All Individual Tracks). Silent tracks have no file. */
    /** Music's Make place: `takes` sounds made from words by the sound server (`soundUrl`), saved as WAVs in the song's
     *  `Samples/Made` folder. `setup` says no server answered, so the window can offer the address. */
    /** Plug-ins found on this computer (docs/design/plugins.md): each file's plug-ins, and files that couldn't be read.
     *  `fresh` reads every file again. */
    plugins?(fresh?: boolean): Promise<{ ok: true; plugins: { file: string; id: string; name: string; vendor: string; version: string; features: string[] }[]; broken: { file: string; message: string }[] } | { ok: false; message: string }>;
    /** Starts plug-in effect `fx`'s program, restoring `state` (base64). `missing`: its file isn't on this computer. */
    pluginStart?(fx: string, file: string, id: string, state?: string): Promise<{ ok: true; name: string; params: { id: number; name: string; module: string; min: number; max: number; default: number; value: number; stepped: boolean; automatable: boolean }[]; latency: number } | { ok: false; message: string; missing?: boolean }>;
    /** Plug-in effect `fx`'s own state, as base64 for the song. */
    pluginSave?(fx: string): Promise<{ ok: true; state: string } | { ok: false; message: string }>;
    pluginStop?(fx: string): Promise<{ ok: true } | { ok: false; message: string }>;
    /** How each effect's plug-in is doing. */
    /** Opens plug-in `fx`'s own window titled `title` (or brings it to the front), or closes it. */
    pluginWindow?(fx: string, open: boolean, title: string): Promise<{ ok: true } | { ok: false; message: string }>;
    /** What happens in a plug-in's own window: a parameter turned there, its state changed, or the window closed. */
    onPlugin?(listener: (note: PluginWindowNote) => void): () => void;
    pluginStatus?(fx: string[]): Promise<{ ok: true; status: Record<string, 'absent' | 'running' | 'late' | 'stopped'> } | { ok: false; message: string }>;
    makeSound?(path: string, ask: { prompt: string; seconds: number; takes: number; seed: number }): Promise<{ ok: true; files: string[] } | { ok: false; message: string; setup?: boolean; files?: string[] }>;
    /** Music's Make place, loops: `takes` loops of `bars` in the song's tempo, key and signature from the loop server
     *  (`loopUrl`, ace-server with ACE-Step 1.5), each cut to exactly its bars and saved like sounds. */
    makeLoop?(path: string, ask: { prompt: string; tempo: number; key: string; signature: readonly [number, number]; bars: number; takes: number; seed: number; /** A part for the arrangement: made once through rather than as a loop (up to 64 bars). */ part?: boolean }): Promise<{ ok: true; files: string[] } | { ok: false; message: string; setup?: boolean; files?: string[] }>;
    /** Make, on an audio clip: seconds `from` to `to` of its WAV made again from words (Repaint), or carried on past its end when `to` is past it (Extend), saved whole in Samples/Made. */
    reworkClip?(path: string, ask: { prompt: string; tempo: number; key: string; signature: readonly [number, number]; file: string; from: number; to: number; seed: number }): Promise<{ ok: true; file: string; seconds: number; extended: boolean } | { ok: false; message: string; setup?: boolean }>;
    /** Who can make whole songs with singing: this computer (`here`), and connected services with what a song costs in US dollars. */
    songMakers?(): Promise<{ ok: true; here: boolean; makers: SongMaker[] }>;
    /** A whole song with singing from words, kept in the song's Samples/Made and split into its voice, drums, bass and the rest where the
     *  splitter is set up. `with` is `device` or a maker's. Empty `words` are written for it; left out, tempo, key and signature are as it suits. */
    makeSong?(path: string, ask: { with: string; prompt: string; words?: string; seconds?: number; tempo?: number; key?: string; signature?: readonly [number, number]; seed?: number }): Promise<MadeSong | { ok: false; message: string; setup?: boolean }>;
    /** One part of a made song sung again with other words, on this computer: all its `words`, and where the part is in seconds. The rest of
     *  the sound, and of each of its `stems`, stays as it was. */
    singAgain?(path: string, ask: { file: string; prompt: string; words: string; from: number; to: number; tempo: number; key: string; signature: readonly [number, number]; seed: number; stems: Partial<Record<SongStem, string>> }): Promise<{ ok: true; file: string; from: number; to: number; stems: { stem: SongStem; file: string }[] } | { ok: false; message: string; setup?: boolean }>;
    /** How far a song being made is. */
    onSongMaking?(listener: (now: { path: string; step: 'making' | 'splitting' | 'listening' }) => void): () => void;
    /** Making sounds on this computer: whether the sound program and model are here, and their download. */
    soundStatus?(): Promise<DeviceSoundStatus | { ok: false; message: string }>;
    /** Downloads the sound program and model, checked against their pinned SHA-256s; progress comes through `onSound`. */
    soundSetup?(): Promise<DeviceSoundStatus | { ok: false; message: string }>;
    soundCancel?(): Promise<{ ok: boolean; message?: string }>;
    soundRemove?(): Promise<{ ok: boolean; message?: string }>;
    onSound?(listener: (status: DeviceSoundStatus) => void): () => void;
    /** The same for loops: ACE-Step's models beside the sound add-on's program (its ace-server), through `onLoop`. */
    loopStatus?(): Promise<DeviceSoundStatus | { ok: false; message: string }>;
    loopSetup?(): Promise<DeviceSoundStatus | { ok: false; message: string }>;
    loopCancel?(): Promise<{ ok: boolean; message?: string }>;
    loopRemove?(): Promise<{ ok: boolean; message?: string }>;
    onLoop?(listener: (status: DeviceSoundStatus) => void): () => void;
    /** The same for hearing recordings (Settings, AI model, Hearing): the listening program and MOSS-Music. */
    listeningStatus?(): Promise<DeviceSoundStatus | { ok: false; message: string }>;
    listeningSetup?(): Promise<DeviceSoundStatus | { ok: false; message: string }>;
    listeningCancel?(): Promise<{ ok: boolean; message?: string }>;
    listeningRemove?(): Promise<{ ok: boolean; message?: string }>;
    onListening?(listener: (status: DeviceSoundStatus) => void): () => void;
    /** The same for stems: the add-on's stem splitter (mobius-demucs) and Demucs's weights, through `onStems`. */
    stemsStatus?(): Promise<DeviceSoundStatus | { ok: false; message: string }>;
    stemsSetup?(): Promise<DeviceSoundStatus | { ok: false; message: string }>;
    stemsCancel?(): Promise<{ ok: boolean; message?: string }>;
    stemsRemove?(): Promise<{ ok: boolean; message?: string }>;
    onStems?(listener: (status: DeviceSoundStatus) => void): () => void;
    /** Separate Stems to New Audio Tracks (Live 12, ch. 22): seconds `start` to `start + seconds` of the song's `file`,
     *  split into Vocals, Drums, Bass and Others in Samples/Processed/Stems/<name>. Progress through `onStemsProgress`. */
    separateStems?(path: string, ask: { file: string; start: number; seconds: number; name: string }): Promise<{ ok: true; stems: { stem: 'vocals' | 'drums' | 'bass' | 'other'; name: string; file: string }[] } | { ok: false; message: string }>;
    onStemsProgress?(listener: (progress: { done: number }) => void): () => void;
    /** The same for changing a voice: the add-on's voice changer (audio.cpp) and SoulX-Singer's voice conversion. */
    voiceStatus?(): Promise<DeviceSoundStatus | { ok: false; message: string }>;
    voiceSetup?(): Promise<DeviceSoundStatus | { ok: false; message: string }>;
    voiceCancel?(): Promise<{ ok: boolean; message?: string }>;
    voiceRemove?(): Promise<{ ok: boolean; message?: string }>;
    onVoice?(listener: (status: DeviceSoundStatus) => void): () => void;
    /** Change Voice: the `take` (a stretch of one of the song's files) sung in the voice of the `voice` stretch, moved
     *  `shift` semitones or to the voice's range (`matchPitch`), kept in Samples/Processed/Voice/<name>.wav. */
    changeVoice?(path: string, ask: { take: { file: string; start: number; seconds: number }; voice: { file: string; start: number; seconds: number }; shift: number; matchPitch: boolean; name: string }): Promise<{ ok: true; file: string } | { ok: false; message: string }>;
    onVoiceProgress?(listener: (progress: { done: number }) => void): () => void;
    /** The same for singing: the voice changer's program, SoulX-Singer's singing model, a word list and an example singer. */
    singStatus?(): Promise<DeviceSoundStatus | { ok: false; message: string }>;
    singSetup?(): Promise<DeviceSoundStatus | { ok: false; message: string }>;
    singCancel?(): Promise<{ ok: boolean; message?: string }>;
    singRemove?(): Promise<{ ok: boolean; message?: string }>;
    onSing?(listener: (status: DeviceSoundStatus) => void): () => void;
    /** Sing: `notes` (seconds from the clip's start) sung to `lyrics`, kept in Samples/Processed/Sing/<name>.wav, by
     * `singer` (a voice as `speakVoice` names it, with its voice box) or the example singer. `octaves` is how far the part was moved to where that singer sings easily, or is to be moved when given.
     * `again` sings only the notes between `from` and `to` (seconds) of the take `file` again, to `line` (the pitch drawn for them, as the take sounds) when given; the rest stays as it was. */
    sing?(path: string, ask: { notes: { start: number; length: number; pitch: number }[]; lyrics: string; name: string; seed?: number; singer?: { voice: string; tune?: SpeakTune }; octaves?: number; again?: { file: string; from: number; to: number; line?: { at: number; pitch: number }[] } }): Promise<{ ok: true; file: string; octaves?: number } | { ok: false; message: string }>;
    /** Listening on this computer began or ended; `slow` while it runs on the processor, the graphics card being short of room. */
    onListeningNow?(listener: (now: { slow: boolean }) => void): () => void;
    onSingProgress?(listener: (progress: { done: number }) => void): () => void;
    /** Listens to the song and says what to turn each track's fader by so it is as loud as `parts` asks (LU against each other). */
    balance?(path: string, song: unknown, parts: Record<string, number>): Promise<{ ok: true; tracks: { id: string; by: number; before: number; after: number }[] } | { ok: false; message: string }>;
    /** How loud the song is on each beat, in LUFS (null where silent), to draw it by; `loudness` is null when a newer ask took over or it has plug-ins. */
    shape?(path: string, song: unknown): Promise<{ ok: true; loudness: (number | null)[] | null } | { ok: false; message: string }>;
    /** Finds the limiter for the end of Main that makes the song `lufs` loud with no peak over `peak` dBTP; the `sections` (the beats they start at) stay apart in loudness. */
    finish?(path: string, song: unknown, lufs: number, peak: number, release: number, sections: number[]): Promise<{ ok: true; made: { gain: number; ceiling: number; soft: boolean; steps: { beat: number; gain: number }[]; before: number; lufs: number; true_peak: number } } | { ok: false; message: string }>;
    renderStems?(path: string, name: string, song?: unknown, format?: string): Promise<{ ok: true; path: string; saved: string; files: { file: string; peakDb: number; over: boolean; clipped?: boolean }[] } | NotesFailure>;
    /** Where playback is, about 30 times a second while playing: each track's level and `master`'s, in dB. */
    onPosition(listener: (position: MusicPosition) => void): () => void;
    /** A control change as if the MIDI keyboard sent it (channel 0 to 15, controller and value 0 to 127). */
    control?(channel: number, number: number, value: number): Promise<{ ok: true } | NotesFailure>;
    /** Each control change (knob, fader, button) from the MIDI keyboard listened to, for the MIDI map. */
    onControl?(listener: (change: { channel: number; number: number; value: number }) => void): () => void;
    /** Each note a MIDI keyboard plays, so Capture hears it (velocity 0 to 1; 0 when the key is lifted). */
    onNote?(listener: (note: { pitch: number; velocity: number }) => void): () => void;
    /** A note as if the keyboard played it (velocity 0 to 127; 0 lifts it), for tests without a keyboard. */
    keyboardNote?(pitch: number, velocity: number): Promise<{ ok: true } | NotesFailure>;
    /** Each move of a held key's expression on the MIDI keyboard (its wheel, slide, pressure; an MPE keyboard's per
     *  note): bend in semitones, slide 0 to 1 (0.5 at rest), pressure 0 to 1 or null until it sends one. */
    onExpression?(listener: (moved: { pitch: number; bend: number; slide: number; pressure: number | null }) => void): () => void;
    /** A MIDI message (its bytes) as if the keyboard sent it, for tests without a keyboard. */
    keyboardMessage?(bytes: number[]): Promise<{ ok: true } | NotesFailure>;
  };
  /** The Design app: designs kept like notes, as JSON in `designs/<folder>/<design>.json`. Only the Tauri shell has it. */
  designs?: NonNullable<MobiusBridge['notes']> & {
    /** Name the design as it is now (`whenMs` left out) or a kept version, so it is kept for good; an empty name takes it off. */
    nameVersion?(path: string, name: string, whenMs?: number): Promise<{ whenMs: number; name: string } | NotesFailure>;
    /** The design saved as a website, in the person's own web pages (`pages/<name>`); the same folder again after the
     *  first time. `kept` names the files the person had changed there, kept beside the new ones. */
    saveSite?(path: string, name: string, files: { path: string; text?: string; base64?: string }[]): Promise<{ folder: string; files: number; kept: string[] } | NotesFailure>;
    /** Where the design's website was saved, or null. */
    site?(path: string): Promise<{ folder: string; files: number } | null>;
  };
  /** The Whiteboard app: boards kept like notes, as JSON in `boards/<folder>/<board>.json`. Only the Tauri shell has it. */
  boards?: NonNullable<MobiusBridge['notes']>;
  /** The Motion app: compositions kept like notes, as JSON in `motion/<folder>/<name>.json`. Only the Tauri shell has it. */
  motion?: NonNullable<MobiusBridge['notes']>;
  /** The 3D app: scenes kept like notes, as JSON in `scene/<folder>/<name>.json`, drawn by the window. Only the Tauri shell has it. */
  scene?: NonNullable<MobiusBridge['notes']> & {
    /** Shapes joined, the others cut out of the first, or only where they overlap: closed meshes in one space, one mesh back. */
    combine?(op: 'join' | 'cut' | 'overlap', shapes: { positions: number[]; indices: number[] }[]): Promise<{ positions: number[]; indices: number[] } | NotesFailure>;
    /** Words as a closed solid shape that stands on the floor, in metres. */
    letters?(ask: { text: string; style: string; height: number; depth: number; round?: number }): Promise<{ positions: number[]; indices: number[] } | NotesFailure>;
    /** Where what falls is at every frame: seven numbers a frame (a place, and a turn as a quaternion) for each thing that falls, in their order. */
    fall?(ask: { fps: number; frames: number; floor: number; things: unknown[] }): Promise<{ paths: number[][] } | NotesFailure>;
    /** A place made by rule, worked out: its ground's heights and picture, and where everything on it stands (scene-worlds.ts). */
    place?(rules: unknown): Promise<Record<string, unknown> | NotesFailure>;
    /** Mobius wants to see a scene (its `scene.look`): the window draws it and answers with `looked`. */
    onLook?(listener: (ask: { id: string; path: string; from: 'camera' | 'around'; look: 'lit' | 'solid'; frames?: number[] }) => void): () => void;
    looked?(id: string, seen: { picture: string; notes: string[] } | { message: string }): Promise<unknown>;
    /** A file saved with the scene's files (a picture, a glTF), taking the place of the one of that name saved before. */
    keep(path: string, file: string, base64: string): Promise<NoteAttachment | NotesFailure>;
    /** Sends a film of the scene to a model (`gateway|model`) that keeps its camera, shapes and timing and makes the look. Costs money. Answers as soon as it is being made. */
    finish?(path: string, model: string, ask: { words: string; /** `data:video/mp4;base64,…` */ film: string; seconds: number; camera: string; pictures: string[] }): Promise<{ ok: true; take: ShotTake } | NotesFailure>;
    /** The scene's finished shots and the models made for it, the newest first. They are kept with its files. */
    takes?(path: string): Promise<{ ok: true; takes: (ShotTake | ModelTake)[] } | NotesFailure>;
    /** Makes a 3D model on this computer from a picture (`data:`), or up to four sides of one thing. Answers as soon as it is being made; `takes` and `onShots` say how it goes. */
    makeModel?(path: string, ask: { pictures: { dataUrl: string; side: string }[]; name: string; detail: string; few: boolean; bones: boolean }): Promise<{ ok: true; take: ModelTake } | NotesFailure>;
    /** A made model's file, a `.glb`. */
    modelFile?(path: string, clip: string): Promise<{ ok: true; base64: string } | NotesFailure>;
    forgetTake?(path: string, id: string): Promise<{ ok: true } | NotesFailure>;
    /** Copies one into a Video project's footage; the take as it is there. */
    takeTo?(path: string, id: string, project: string): Promise<{ ok: true; take: ShotTake } | NotesFailure>;
    onShots?(listener: (change: { path: string }) => void): () => void;
    /** Where one plays from, when it is not the `media` address (the preview). */
    clipUrl?(path: string, clip: string): Promise<string | null>;
  };
  /** The Media app: the person's films, shows, music, podcasts and audiobooks, in folders they added. Only the Tauri shell has it. */
  media?: {
    /** `media/library.json` (podcasts, where each item was left, playlists) and the folders Media watches. */
    library(): Promise<{ text: string; folders: { path: string; name: string }[] } | NotesFailure>;
    /** Writes the library whole. The folders are not in it: only addFolder changes those. */
    setLibrary(text: string): Promise<{ ok: true } | NotesFailure>;
    /** Asks the person for a folder and watches it. */
    addFolder(): Promise<{ ok: true; folders: { path: string; name: string }[] } | { ok: false; cancelled: true } | NotesFailure>;
    /** Stops watching a folder (by its number); its files stay. */
    removeFolder(index: number): Promise<{ ok: true; folders: { path: string; name: string }[] } | NotesFailure>;
    /** Every audio and video file in the folders and the downloaded podcasts, with its tags. */
    scan(): Promise<{ items: MediaFound[]; truncated: boolean; missing: string[] } | NotesFailure>;
    /** A file's picture (its own, or a cover beside it), as a `data:` address; null when it has none. */
    cover(key: string): Promise<{ dataUrl: string | null } | NotesFailure>;
    /** A film's subtitle files beside it. */
    subtitles(key: string): Promise<{ tracks: { kind: 'vtt' | 'srt'; label: string; text: string }[] } | NotesFailure>;
    /** The chapters inside a file (an .m4b's, or an MP3's ID3 chapters); empty when it has none. */
    chapters?(key: string): Promise<{ chapters: { start: number; title: string }[] } | NotesFailure>;
    /** A podcast feed's text, read from the web. */
    fetchFeed(url: string): Promise<{ text: string } | NotesFailure>;
    /** Downloads an episode into `media/Podcasts/<show>/<name>`; gives its key. */
    download(url: string, show: string, name: string): Promise<{ key: string } | NotesFailure>;
    onChanged(listener: (change: { path: string | null; by: string }) => void): () => void;
  };
  /** The Rooms app: homes kept like notes, as JSON in `rooms/<folder>/<home>.json` (walls, doors, windows, room names), drawn by the window. Only the Tauri shell has it. */
  rooms?: NonNullable<MobiusBridge['notes']> & {
    /** A file saved with the home's files (its plan, a picture, a glTF), taking the place of the one of that name saved before. */
    keep(path: string, file: string, base64: string): Promise<NoteAttachment | NotesFailure>;
  };
  /** The Play app: games kept like notes, as JSON in `play/<folder>/<name>.json` with the rest of each game's files in `<name> files/` beside it (docs/agent/play.md). The game itself is drawn by its engine in a framed page of its own (crates/mobius-play/web). Only the Tauri shell has it. */
  play?: NonNullable<MobiusBridge['notes']> & {
    /** Every file of a game: text as it is, models and sounds in base64. The game's own page is `game.json`. */
    files(path: string): Promise<{ ok: true; texts: Record<string, string>; data: Record<string, string> } | NotesFailure>;
    /** Writes kinds, squares, levels and rules beside the page, and models (`models/<name>.glb`) and pictures (`pictures/<name>.png`, `.jpg`) in base64; null takes one away. */
    put(path: string, files: Record<string, string | null>): Promise<{ ok: true } | NotesFailure>;
    /** The game read as the engine reads it: what is wrong with it, if anything. */
    check(path: string): Promise<{ ok: true; said: { ok: boolean; problem?: string } } | NotesFailure>;
    /** Whether Mobius's own voice is set up on this computer, so that people in a game can say their lines aloud. */
    voiceReady?(): Promise<{ ok: true; ready: boolean } | NotesFailure>;
    /** One line said in the voice somebody in a game has, as the file the game keeps it in (`voices/….ogg`). It takes a few seconds, and costs nothing. */
    voice?(words: string, voice: { of: string; like?: string; high?: number; pace?: number }): Promise<{ ok: true; file: string; base64: string } | NotesFailure>;
    /** The game played by itself, to see whether it can be won: all of it, or one of its levels. `near` is the thing that stands nearest to where it fell or was caught. */
    try(path: string, level?: string): Promise<{ ok: true; won: boolean; seconds: number; falls: number; stuck: string | null; levels?: { level: string; seconds: number; falls: number; caught: number }[]; troubles?: { level: string; how: 'fell' | 'caught'; at: [number, number, number]; near: string | null }[] } | NotesFailure>;
    /** A new game from a finished one (`lantern-island`, `lantern-trail`, `coast-road`, `acorn-wood`, `open-ground`). */
    start(folder: string, title: string, from: string): Promise<{ ok: true; path: string; content: string; modified: number } | NotesFailure>;
    /** The game as one web page, saved in exports; gives where. */
    sharePage(path: string): Promise<{ ok: true; saved: string; name: string } | NotesFailure>;
    /** The game's picture as it was last seen (JPEG), or one of its level's, or a new one to keep. */
    cover(path: string, base64?: string | null, level?: string): Promise<{ ok: true; base64: string | null } | NotesFailure>;
  };
  /** The Circuits app: circuits kept like notes, as JSON in `circuits/<folder>/<name>.json` (parts, and the wires between their pins); what is joined and what it does is worked out by the host (crates/mobius-circuit). Only the Tauri shell has it. */
  circuits?: NonNullable<MobiusBridge['notes']> & {
    /** What is joined to what, and what is wrong with it. */
    look(text: string): Promise<{ ok: true; nets: { name: string; ground: boolean; pins: string[]; wires: string[]; joints: string[] }[]; problems: CircuitProblem[] } | NotesFailure>;
    /** How long one of its turns takes, in seconds; null when nothing in it goes round. */
    pace(text: string): Promise<{ ok: true; period: number | null } | NotesFailure>;
    /** The next `seconds`, from where `state` left it (null: from the moment it is switched on), as evenly spaced samples: volts by net as `look` lists them, amps by part. */
    run(text: string, state: unknown, seconds: number, samples: number): Promise<{ ok: true; from: number; to: number; samples: number; volts: number[][]; amps: Record<string, number[]>; warnings: CircuitProblem[]; state: unknown } | NotesFailure>;
    /** The board it is made on, completed: parts without a place are given one and missing copper is laid. `again` lays the copper anew, places every part anew too, or does that only when one no longer fits. */
    board?(text: string, again?: 'copper' | 'all' | 'fit'): Promise<({ ok: true } & CircuitBoardLook) | NotesFailure>;
    /** What a board maker takes, as one zip in base64. `values` are the parts' values in words. */
    make?(text: string, name: string, values: Record<string, string>): Promise<{ ok: true; files: string[]; zip: string } | NotesFailure>;
    /** A case for its board: a new part in CAD, whose path in CAD's folder is given back. */
    case?(text: string, name: string): Promise<{ ok: true; path: string } | NotesFailure>;
    /** Files of text as one zip in base64. */
    pack?(files: { name: string; text: string }[]): Promise<{ ok: true; zip: string } | NotesFailure>;
    keep(path: string, file: string, base64: string): Promise<NoteAttachment | NotesFailure>;
  };
  /** The Model app: parts kept like notes, as JSON in `cad/<folder>/<name>.json`, built by the host with Manifold. Only the Tauri shell has it. */
  cad?: NonNullable<MobiusBridge['notes']> & {
    /** The part built from its text (saved or not): corners and triangles as little-endian base64, its volume, its box and shapes that could not be made. */
    /** `path` is the part, whose files folder holds the meshes it brought in. */
    mesh(text: string, path?: string): Promise<CadMeshData | NotesFailure>;
    /** The part built and saved beside it as `<name>.stl`, `.obj`, `.3mf` or `.step` (exact solids, from CAD's Open CASCADE kernel where this copy has it), in its files folder. For a printer an assembly comes apart: an STL for each component (all of them in `saved`), or one 3MF with them side by side. */
    export(path: string, kind: 'stl' | 'obj' | '3mf' | 'step', text: string): Promise<(NoteAttachment & { saved?: { name: string; ref: string }[] }) | NotesFailure>;
    /** What there is to print, each lying as the export has it: the part, or an assembly's components (`ids`: the ones it stands for). */
    prints?(text: string, path?: string): Promise<{ ok: true; prints: { ids: string[]; name: string; mesh: CadMeshData }[] } | NotesFailure>;
    /** The solids in a STEP file that is in the part's files (`file` is its `ref`), before they are brought in. */
    stepSolids?(path: string, file: string): Promise<{ ok: true; solids: CadStepSolid[] } | NotesFailure>;
    /** The stress check the part's text sets up in `stress`, worked out by finite elements: seconds, not at once. */
    stress?(text: string, path?: string): Promise<({ ok: true } & CadStressData) | NotesFailure>;
    /** The toolpaths the part's text sets up in `mill`: seconds, not at once. */
    toolpaths?(text: string, path?: string): Promise<({ ok: true } & CadMillData) | NotesFailure>;
    /** The toolpaths' G-code saved in the part's files folder, each file taking the place of one with its name. */
    saveToolpaths?(path: string, files: { name: string; text: string }[]): Promise<{ ok: true; saved: string[] } | NotesFailure>;
    /** The part's drawing views (front, top, right, from a corner) on CAD's exact kernel: lines on the page in mm. */
    drawing(text: string, path?: string): Promise<{ ok: true; drawing: CadDrawingData } | NotesFailure>;
    /** A drawing laid out on its sheet, saved in the part's files folder as `<name> drawing.dxf` or `.svg`. */
    saveDrawing(path: string, kind: 'dxf' | 'svg', content: string): Promise<NoteAttachment | NotesFailure>;
  };
}

/** A service that makes whole songs, and what one costs in US dollars. */
export interface SongMaker { with: string; label: string; service: string; song: number }
export type SongStem = 'vocals' | 'drums' | 'bass' | 'other';
/** A song Mobius made: its sound, its time, and where each verse and chorus starts, in seconds. */
export interface MadeSong {
  ok: true;
  file: string;
  name: string;
  prompt: string;
  seconds: number;
  tempo: number;
  key: string;
  signature: [number, number];
  /** Where beat one of its first bar is, in seconds. */
  downbeat: number;
  sections: { name: string; words: string; from: number }[];
  /** Whether every part's place was heard or told; otherwise some are worked out from how long they are. */
  placed: boolean;
  stems: { stem: SongStem; file: string }[];
  /** Whether the splitter is set up. */
  splits: boolean;
  /** Who made it, in words, and the `with` it was asked for with. */
  by: string;
  with: string;
  cost: number | null;
}

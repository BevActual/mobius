/** Recorder: the screen, the camera, the voice and screenshots (docs/design/recorder.md). */
import type { MobiusBridge } from '../ipc';
import type { NotesFailure } from './notes';

export type RecordingKind = 'screen' | 'camera' | 'voice' | 'screenshot';
/** Where the mouse was pressed: seconds into the recording, and the place in the picture, 0 to 1 from its top left. */
export interface RecordedClick { at: number; x: number; y: number }
/** Words said from `start` to `end` seconds of the recording. */
export interface RecordedWords { start: number; end: number; text: string }
/** What is known of a recording, in its `about.json`. */
export interface RecordingAbout {
  kind?: RecordingKind;
  /** When it was made (RFC 3339). */
  at?: string;
  seconds?: number;
  /** It has the camera beside the screen. */
  camera?: boolean;
  /** Its sound is worth listening to: a microphone or the computer's sound was on. */
  sound?: boolean;
  clicks?: RecordedClick[];
  /** What was said; absent until it has been listened to. */
  said?: RecordedWords[];
  /** Where someone speaks, in seconds; absent until it has been listened to. */
  spoken?: [number, number][];
  /** How the film is finished. */
  film?: RecordingFilm;
  collection?: string;
  /** Still being recorded, or it ended without being finished. */
  going?: boolean;
  /** The marks on a screenshot, so they can be changed later. */
  marks?: unknown;
}
export interface RecordingFilm { zoom?: boolean; captions?: boolean; pauses?: boolean; camera?: 'tl' | 'tr' | 'bl' | 'br' | 'off'; background?: string }
export interface Recording {
  name: string;
  kind: RecordingKind;
  about: RecordingAbout;
  /** Its tracks: Screen.webm, Camera.webm, Voice.webm. */
  clips: string[];
  hasCut: boolean;
  /** Cut off before it was finished: `end` makes a whole recording of what there is. */
  unfinished: boolean;
  markedUp: boolean;
}
export type RecordingPicture = 'Screenshot.png' | 'Marked up.png' | 'Cover.jpg';

/** A screen or a window that can be recorded, with a small picture of it as it is now. */
export interface RecordingSource { id: string; name: string; app?: string; main?: boolean; width: number; height: number; picture: string | null }
/** What Recorder's bar over other programs shows. */
export interface RecorderBarView {
  /** Seconds recorded up to `since`, which is when it last went on (epoch ms), or null while it is paused. */
  seconds: number;
  since: number | null;
  /** The camera shown as a small round, by its device id ('' for the usual one); null when it is off. */
  camera: string | null;
  mic: boolean;
  /** A long page being taken instead of a film: how far it is, in windows' heights, and whether it went by too fast. */
  page?: { screens: number; lost: boolean };
}
export type RecorderBarAction = 'stop' | 'pause' | 'resume' | 'discard' | 'open';

export interface RecorderBridge {
  /** What was recorded, kept in `recordings/`. Only the Tauri shell has it. */
  recordings?: {
    list(): Promise<Recording[] | NotesFailure>;
    begin(name: string, kind: RecordingKind): Promise<{ name: string } | NotesFailure>;
    /** The next piece of a track (base64). `at` is how many bytes were sent before it. */
    append(name: string, track: string, at: number, piece: string): Promise<{ bytes: number } | NotesFailure>;
    /** Finishes every track, and answers how long each is. */
    end(name: string): Promise<{ name: string; tracks: Record<string, number | null>; about: RecordingAbout } | NotesFailure>;
    /** Changes the fields given; null takes one away. */
    changeAbout(name: string, change: { [K in keyof RecordingAbout]?: RecordingAbout[K] | null }): Promise<{ name: string; about: RecordingAbout } | NotesFailure>;
    savePicture(name: string, file: RecordingPicture, data: string): Promise<{ name: string; file: string } | NotesFailure>;
    /** As a data: address; null when there is none. */
    picture(name: string, file: RecordingPicture): Promise<string | null | NotesFailure>;
    rename(name: string, to: string): Promise<{ name: string } | NotesFailure>;
    /** A WebM film (base64) with its length and places written in, as the window's recorder leaves them out. */
    wholeFilm(film: string): Promise<{ film: string } | NotesFailure>;
    /** A Video project of it, its tracks and its cut copied. */
    toVideo(name: string): Promise<{ project: string } | NotesFailure>;
    onChanged(listener: (change: { name: string | null; by: string }) => void): () => void;
  } & Pick<NonNullable<MobiusBridge['video']>, 'readCut' | 'saveCut' | 'saveExport' | 'showExports' | 'showFolder' | 'peaks' | 'spoken' | 'writeDown' | 'doneListening'>;
  /** The screen's side of it: what there is to record, leave to record it, and the bar over other programs. */
  recording?: {
    sources(): Promise<{ ok: true; screens: RecordingSource[]; windows: RecordingSource[] } | { ok: false; message: string }>;
    /** The person pressed Record or Screenshot: the next request for the screen is let through. */
    allow(): Promise<void>;
    /** Mobius steps out of the picture. */
    aside(): Promise<void>;
    /** Shows the bar and notes where the mouse is pressed, until `end`. With `presses` false the mouse is not listened to (a long page). */
    begin(source: string, aside: boolean, presses?: boolean): Promise<void>;
    push(view: RecorderBarView): Promise<void>;
    /** Puts the bar away; answers the presses, `at` in milliseconds since `begin`. */
    end(): Promise<RecordedClick[]>;
    /** Brings Mobius back to the front. */
    forward(): Promise<void>;
    /** A screenshot on top of everything, in a small window of its own. */
    pin(name: string): Promise<{ ok: true } | NotesFailure>;
    /** From a pinned screenshot's window only: its own picture, a step bigger (1) or smaller (-1), and closing it. */
    pinned(): Promise<{ name: string; picture: string } | null>;
    sizePin(by: 1 | -1): Promise<void>;
    closePin(): Promise<void>;
    last(): Promise<RecorderBarView | null>;
    act(action: RecorderBarAction): Promise<void>;
    onView(listener: (view: RecorderBarView) => void): () => void;
    onAct(listener: (action: RecorderBarAction) => void): () => void;
  };
}

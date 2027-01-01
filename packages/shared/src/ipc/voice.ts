/** Listening, speaking, voices and meetings. */

/** A model's name as a server knows it: short, one line, nothing odd. */
export const LISTEN_WITH = ['device', 'chat', 'local', 'elevenlabs', 'off'] as const;
export type ListenWith = (typeof LISTEN_WITH)[number];
/** A meeting heard by Mobius: a part finished, a part that couldn't be kept, or the end. */
export type MeetingEvent =
  | { kind: 'part'; index: number; start: number; seconds: number }
  | { kind: 'problem'; message: string }
  | { kind: 'ended'; seconds?: number; error?: string };
/** The models for listening on this computer: Moonshine v2, the quickest and lightest (English); Whisper base.en and
 * small.en; or Parakeet v3, the most accurate (25 European languages, found by itself) and the largest download. */
export const LISTEN_MODELS = ['moonshine', 'base.en', 'small.en', 'parakeet-v3'] as const;
export type ListenModel = (typeof LISTEN_MODELS)[number];
/** Listening on this computer: not set up, downloading, ready, or failed (`offline` when GitHub couldn't be reached). */
/** A model Mobius runs in its own voice program: one to listen with, Kokoro to speak with, or the speaker models that
 * label who spoke in a meeting's transcript. */
/** `studio` is the Studio voice: MOSS on this computer's NVIDIA card. */
/** `supertonic` is Supertonic 3, the light voice; `kokoro` is Kokoro. */
export type DeviceModel = ListenModel | 'kokoro' | 'supertonic' | 'nano' | 'nano-encoder' | 'designer' | 'speakers' | 'studio';
/** Mobius's own voice on this computer (Chatterbox Nano speaking in the Studio voice), by its name in speakVoice. */
export const MOBIUS_VOICE = 'mobius';
/** The voice box for Mobius's voice: each knob 0 (or absent) leaves the voice as it is. */
export interface SpeakTune {
  /** Semitones, -6 to 6. */
  pitch?: number;
  /** -1 brighter to 1 warmer. */
  warmth?: number;
  /** Air in the voice, 0 to 1. */
  breath?: number;
  /** How freely it delivers lines, 0 steady to 1 lively; 0.4 when absent. */
  expressive?: number;
  /** How far its pitch moves, -1 flat to 1 animated. */
  range?: number;
  /** -1 a smaller to 1 a bigger-sounding person, at the same pitch. */
  size?: number;
  /** Silences between phrases, -1 tight to 1 relaxed. */
  pauses?: number;
  /** 0 close up to 1 across a room. */
  room?: number;
  /** 0 as made to 1 broadcast: even loudness, fuller lows. */
  presence?: number;
  /** Character effects, each 0 to 1: deeper voices under it, a buzz at one pitch, inside a helmet, down a radio, a great
   * hall, and a mask's breath before each line. */
  layers?: number;
  robot?: number;
  mask?: number;
  radio?: number;
  echo?: number;
  breathing?: number;
  /** A mood of the same voice whose delivery it follows; absent for the voice as recorded. */
  mood?: SpeakMood;
  /** A base voice mixed into its sound, and how much (0 to 1). */
  blend?: { with: NanoBaseVoice; amount: number };
}
export const SPEAK_MOODS = ['calm', 'friendly', 'excited', 'serious'] as const;
/** Base voices for Mobius's voice (Kokoro's English voices and voices made from a description, spoken by Nano), saved in speakVoice as `nano:<id>`. Nano
 * speaks American whoever it copies, so none is called British. */
export const NANO_BASE_VOICES = [
  { id: 'af_heart', label: 'Heart (woman, warm)' }, { id: 'af_bella', label: 'Bella (woman, bright)' }, { id: 'af_nicole', label: 'Nicole (woman, soft)' },
  { id: 'af_sarah', label: 'Sarah (woman, clear)' }, { id: 'af_sky', label: 'Sky (woman, light)' }, { id: 'af_nova', label: 'Nova (woman, crisp)' },
  { id: 'am_michael', label: 'Michael (man, warm)' }, { id: 'am_fenrir', label: 'Fenrir (man, strong)' }, { id: 'am_puck', label: 'Puck (man, lively)' },
  { id: 'am_echo', label: 'Echo (man, soft)' }, { id: 'am_onyx', label: 'Onyx (man, deep)' }, { id: 'am_eric', label: 'Eric (man, plain)' },
  { id: 'bf_emma', label: 'Emma (woman, warm)' }, { id: 'bf_isabella', label: 'Isabella (woman, clear)' }, { id: 'bf_lily', label: 'Lily (woman, soft)' },
  { id: 'bm_george', label: 'George (man, deep)' }, { id: 'bm_fable', label: 'Fable (man, storyteller)' }, { id: 'bm_lewis', label: 'Lewis (man, deep, calm)' },
  { id: 'bm_daniel', label: 'Daniel (man, calm)' },
  { id: 'rose', label: 'Rose (woman, grandmother, warm)' },
  { id: 'zoe', label: 'Zoe (woman, bubbly, young)' },
  { id: 'luna', label: 'Luna (woman, soft, almost whispering)' },
  { id: 'claire', label: 'Claire (woman, news anchor)' },
  { id: 'serena', label: 'Serena (woman, low, meditation guide)' },
  { id: 'pip', label: 'Pip (woman, light, playful)' },
  { id: 'walter', label: 'Walter (man, old storyteller)' },
  { id: 'victor', label: 'Victor (man, deep narrator)' },
  { id: 'miles', label: 'Miles (man, late-night radio)' },
  { id: 'theo', label: 'Theo (man, professor)' },
  { id: 'hank', label: 'Hank (man, gruff)' },
  { id: 'edmund', label: 'Edmund (man, formal butler)' },
  { id: 'marcus', label: 'Marcus (man, energetic coach)' },
  { id: 'ben', label: 'Ben (man, cheerful, young)' },
  { id: 'toby', label: 'Toby (man, nerdy teenager)' },
] as const;
export type NanoBaseVoice = (typeof NANO_BASE_VOICES)[number]['id'];
export type SpeakMood = (typeof SPEAK_MOODS)[number];
const TUNE_RANGES: Record<Exclude<keyof SpeakTune, 'mood' | 'blend'>, [number, number]> = { pitch: [-12, 12], warmth: [-1, 1], breath: [0, 1], expressive: [0, 1], range: [-1, 1], size: [-1, 1], pauses: [-1, 1], room: [0, 1], presence: [0, 1], layers: [0, 1], robot: [0, 1], mask: [0, 1], radio: [0, 1], echo: [0, 1], breathing: [0, 1] };
const isBlend = (x: unknown): boolean =>
  typeof x === 'object' && x !== null && Object.keys(x).length === 2 && NANO_BASE_VOICES.some((b) => b.id === (x as { with?: unknown }).with) && typeof (x as { amount?: unknown }).amount === 'number' && Number.isFinite((x as { amount: number }).amount) && (x as { amount: number }).amount >= 0 && (x as { amount: number }).amount <= 1;
export const isSpeakTune = (v: unknown): v is SpeakTune =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && Object.entries(v).every(([k, x]) => k === 'mood' ? (SPEAK_MOODS as readonly unknown[]).includes(x) : k === 'blend' ? isBlend(x) : k in TUNE_RANGES && typeof x === 'number' && Number.isFinite(x) && x >= TUNE_RANGES[k as Exclude<keyof SpeakTune, 'mood' | 'blend'>][0] && x <= TUNE_RANGES[k as Exclude<keyof SpeakTune, 'mood' | 'blend'>][1]);
/** A voice the person made and named: the base voice, its voice box and its speed. */
export interface MyVoice { name: string; voice: string; tune: SpeakTune; speed: number }
export const isMyVoice = (x: unknown): x is MyVoice => {
  if (typeof x !== 'object' || x === null || Object.keys(x).length !== 4) return false;
  const v = x as Record<string, unknown>;
  return typeof v.name === 'string' && v.name.trim() !== '' && v.name.length <= 40 && !/\p{Cc}/u.test(v.name) && typeof v.voice === 'string' && v.voice.length <= 100 && !/\p{Cc}/u.test(v.voice) && isSpeakTune(v.tune) && typeof v.speed === 'number' && v.speed >= 0.5 && v.speed <= 2;
};
/** Supertonic 3's ten voices on this computer, by Mobius's own names. */
export const SUPERTONIC_VOICES = [
  { id: 'st_f1', label: 'Woman 1' }, { id: 'st_f2', label: 'Woman 2' }, { id: 'st_f3', label: 'Woman 3' }, { id: 'st_f4', label: 'Woman 4' }, { id: 'st_f5', label: 'Woman 5' },
  { id: 'st_m1', label: 'Man 1' }, { id: 'st_m2', label: 'Man 2' }, { id: 'st_m3', label: 'Man 3' }, { id: 'st_m4', label: 'Man 4' }, { id: 'st_m5', label: 'Man 5' },
] as const;
/** Kokoro's English voices on this computer: its own names, American (a…) and British (b…). */
export const KOKORO_VOICES = [
  { id: 'af_heart', label: 'Heart (American)' }, { id: 'af_bella', label: 'Bella (American)' }, { id: 'af_nicole', label: 'Nicole (American)' },
  { id: 'am_michael', label: 'Michael (American)' }, { id: 'am_fenrir', label: 'Fenrir (American)' },
  { id: 'bf_emma', label: 'Emma (British)' }, { id: 'bf_isabella', label: 'Isabella (British)' }, { id: 'bm_george', label: 'George (British)' }, { id: 'bm_fable', label: 'Fable (British)' },
] as const;
export interface DeviceVoiceStatus {
  state: 'absent' | 'downloading' | 'ready' | 'failed';
  model: DeviceModel;
  /** Whether there is a build of the program for this computer at all. */
  available: boolean;
  /** What the model takes on disk. */
  bytes: number;
  /** For a voice that isn't set up: the voice on this computer that speaks until it is. */
  meanwhile?: 'nano' | 'supertonic' | 'kokoro';
  done?: number;
  total?: number;
  message?: string;
  offline?: boolean;
}
/** The sound add-on for Music's Make place (crates/mobius-center/src/sound/sound_local.rs). */
export interface DeviceSoundStatus {
  state: 'absent' | 'downloading' | 'ready' | 'failed';
  /** Whether a build of the sound program is published for this computer. */
  available: boolean;
  /** What the program and model take to download. */
  bytes: number;
  /** The graphics card it needs, said before the download. */
  needs: string;
  /** The build chosen for this computer's graphics card. */
  backend: string;
  done?: number;
  total?: number;
  message?: string;
  offline?: boolean;
}
export const SPEAK_WITH = ['device', 'studio', 'local', 'elevenlabs', 'off'] as const;
export type SpeakWith = (typeof SPEAK_WITH)[number];
/** A speech server's address: http or https, one line, no spaces, up to 300 characters. */
export const isVoiceUrl = (v: unknown): v is string => typeof v === 'string' && /^https?:\/\/\S+$/.test(v) && v.length > 8 && v.length <= 300 && !/[\u0000-\u001f\u007f]/.test(v);
export const DEFAULT_DICTATION_MODEL = 'whisper-1';
/** When Mobius speaks its replies aloud: automatic (it answers aloud when you spoke), always, or never. */
export type SpeakReplies = 'auto' | 'always' | 'never';

/** What the bridge does for this area (a part of `MobiusBridge`). */
export interface VoiceBridge {
  /** Settings, Voice: try the server chosen for listening or speaking. */
  voice?: {
    test(job: 'listen' | 'speak'): Promise<{ ok: true; message: string } | { ok: false; error: string }>;
    /** Whether a speech server answers at the address saved for this computer. Nothing is installed or started. */
    local?(job: 'listen' | 'speak'): Promise<{ ok: true; ready: boolean; url: string } | { ok: false; error: string }>;
    /** Words read aloud with the service chosen for speaking, as a data: URL of the sound. `setup` when nothing is chosen. */
    speak?(text: string): Promise<{ ok: true; audio: string } | { ok: false; error: string; setup?: boolean }>;
    /** Starts loading listening and speaking on this computer (when they are chosen), so the first answer isn't kept waiting. */
    warm?(): Promise<{ ok: true }>;
    /** Mobius's voice from a description: the base voice, voice box and speed it reads as. Nothing is saved. */
    design?(description: string): Promise<{ ok: true; speakVoice: string; speakTune: SpeakTune; speakSpeed?: number; summary: string } | { ok: false; error: string }>;
    /** A voice box and speed changed by saying so ("warmer and a bit slower"). Nothing is saved. */
    change?(asked: string, tune: SpeakTune, speed: number): Promise<{ ok: true; speakTune: SpeakTune; speakSpeed: number; summary: string } | { ok: false; error: string }>;
    /** A voice from a recording of someone talking (base64 of a 24 kHz one-channel WAV, about five seconds): its name for speakVoice. The recording is not kept. */
    fromRecording?(wav: string): Promise<{ ok: true; voice: string } | { ok: false; error: string; setup?: boolean }>;
    /** A new voice made from a description (about half a minute, another one each time): its name for speakVoice, the character effects described, and a line said in it as a data: URL. */
    make?(description: string): Promise<{ ok: true; voice: string; speakTune: SpeakTune; sample: string } | { ok: false; error: string; setup?: boolean }>;
    /** A line said in one of Mobius's voices with a voice box, as a data: URL: to hear one before it is kept. */
    say?(text: string, voice: string, tune: SpeakTune): Promise<{ ok: true; audio: string } | { ok: false; error: string }>;
    /** Takes a voice made here off this computer. */
    forget?(voice: string): Promise<{ ok: true } | { ok: false; error: string }>;
    /** Listening on this computer, for free: whether the program and a Whisper model (the chosen one when none is named) are here. */
    deviceStatus?(model?: DeviceModel): Promise<DeviceVoiceStatus | { ok: false; error: string }>;
    /** Downloads the program and the model, checked against their pinned SHA-256s; progress comes through `onDevice`. */
    deviceSetup?(model?: DeviceModel): Promise<DeviceVoiceStatus | { ok: false; error: string }>;
    /** Takes a model off this computer (listening's, the chosen one when none is named, or Kokoro), and the program once none is left. */
    deviceRemove?(model?: DeviceModel): Promise<{ ok: true } | { ok: false; error: string }>;
    onDevice?(listener: (status: DeviceVoiceStatus) => void): () => void;
  };
  /**
   * A meeting heard from the microphone by Mobius itself, in 16 kHz parts, rather than by the window. Each part is
   * written down when asked for, with whoever is chosen for listening, and its sound deleted then.
   */
  meeting?: {
    /** Whether meetings are heard here; when not, the window records them itself. */
    available(): Promise<{ ok: true; here: boolean }>;
    start(partSeconds?: number): Promise<{ ok: true; device: string } | { ok: false; error: string }>;
    /** Stops hearing; the last part and the end are sent as events before it answers. */
    stop(): Promise<{ ok: true } | { ok: false; error: string }>;
    /** Stops hearing and deletes what was heard. */
    cancel(): Promise<{ ok: true }>;
    /** One part's words; `start` and `seconds` place it in the meeting. */
    transcribe(index: number): Promise<{ ok: true; text: string; start: number; seconds: number; segments?: Array<{ start: number; end: number; text: string }> } | { ok: false; error: string; setup?: boolean }>;
    onEvent(listener: (event: MeetingEvent) => void): () => void;
  };
}

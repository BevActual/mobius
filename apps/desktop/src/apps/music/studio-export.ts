/** What an export is written as (mobius_audio::export): 32-bit float WAV as Music renders, or 24/16-bit WAV or FLAC,
 *  dithered once on the way down, or MP3 at 320 kbps as Live makes it (192 kbps for a smaller file). Kept per computer. */
export type ExportFormat = 'wav32' | 'wav24' | 'wav16' | 'flac24' | 'flac16' | 'mp3' | 'mp3-192';
export const EXPORT_FORMATS: readonly { id: ExportFormat; label: string; ext: 'wav' | 'flac' | 'mp3'; word: string }[] = [
  { id: 'wav32', label: 'WAV, 32-bit float', ext: 'wav', word: 'WAV' }, { id: 'wav24', label: 'WAV, 24-bit', ext: 'wav', word: 'WAV' },
  { id: 'wav16', label: 'WAV, 16-bit', ext: 'wav', word: 'WAV' }, { id: 'flac24', label: 'FLAC, 24-bit', ext: 'flac', word: 'FLAC' },
  { id: 'flac16', label: 'FLAC, 16-bit', ext: 'flac', word: 'FLAC' }, { id: 'mp3', label: 'MP3, 320 kbps', ext: 'mp3', word: 'MP3' },
  { id: 'mp3-192', label: 'MP3, 192 kbps', ext: 'mp3', word: 'MP3' },
];
/** Where the chosen export format is kept on this computer (Music's Export menu and Settings › Apps › Music). */
export const EXPORT_FORMAT = 'mobius.music.export-format';

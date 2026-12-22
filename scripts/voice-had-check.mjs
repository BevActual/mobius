// Runs the voice program with the files people had before Mobius's own voice: Kokoro reads a line, then Whisper and
// Moonshine write it down again. A new program must keep working with them, because Mobius fetches the program by
// itself and leaves the models as they are. Fails when a line cannot be read, or comes back as other words.
//   node scripts/voice-had-check.mjs <mobius-voice> <folder with kokoro-*, whisper-*, moonshine-* and silero_vad.onnx>
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';

const [exe, folder] = process.argv.slice(2);
if (!exe || !folder) throw new Error('usage: voice-had-check.mjs <mobius-voice> <folder>');
const TEXT = 'There are three new messages, and one of them looks important.';
const at = (name) => join(folder, name);
const child = spawn(exe, [], { stdio: ['pipe', 'pipe', 'inherit'] });
const waiting = new Map();
createInterface({ input: child.stdout }).on('line', (line) => {
  const answer = JSON.parse(line);
  waiting.get(answer.id)?.(answer);
});
child.on('exit', (code) => { for (const done of waiting.values()) done({ ok: false, error: `the program ended (${code})` }); });
let id = 0;
let failures = 0;
// The words, without case or punctuation; a listener may write a number as a digit.
const words = (text) => String(text ?? '').toLowerCase().replace(/\b3\b/g, 'three').match(/[a-z']+/g)?.join(' ') ?? '';
const written = (answer) => (answer.segments ?? []).map((s) => s.text.trim()).join(' ');
async function ask(name, request, good, said) {
  id += 1;
  const started = performance.now();
  const answer = await new Promise((done) => {
    waiting.set(id, done);
    child.stdin.write(`${JSON.stringify({ id, ...request })}\n`);
  });
  const ok = answer.ok === true && good(answer);
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${((performance.now() - started) / 1000).toFixed(2)} s, ${answer.error ?? said(answer)}`);
  return ok;
}

/** Kokoro speaks at 24 kHz and the listeners take 16 kHz, as Mobius records: one channel, 16 bits. */
function to16k(from, to) {
  const wav = readFileSync(from);
  const data = wav.indexOf('data', 12, 'latin1');
  if (wav.readUInt32LE(24) !== 24_000 || wav.readUInt16LE(34) !== 16 || data < 0) throw new Error('Kokoro\'s sound is not 16-bit at 24 kHz');
  const start = data + 8;
  const sample = (i) => wav.readInt16LE(start + 2 * Math.min(Math.max(i, 0), (wav.length - start) / 2 - 1 | 0));
  const count = Math.floor((wav.length - start) / 3);
  const made = Buffer.alloc(44 + 2 * count);
  wav.copy(made, 0, 0, 36);
  made.write('data', 36, 'latin1');
  made.writeUInt32LE(36 + 2 * count, 4);
  made.writeUInt32LE(16, 16);
  made.writeUInt32LE(16_000, 24);
  made.writeUInt32LE(32_000, 28);
  made.writeUInt32LE(2 * count, 40);
  for (let i = 0; i < count; i += 1) {
    const mid = Math.floor(i * 1.5);
    const value = i % 2 === 0 ? (sample(mid - 1) + 2 * sample(mid) + sample(mid + 1)) / 4 : (sample(mid) + sample(mid + 1)) / 2;
    made.writeInt16LE(Math.round(value), 44 + 2 * i);
  }
  writeFileSync(to, made);
}

const out = mkdtempSync(join(tmpdir(), 'mobius-had-'));
const kokoro = (lexicon) => ({ model: at('kokoro-model.onnx'), voices: at('kokoro-voices.bin'), tokens: at('kokoro-tokens.txt'), lexicon: at(lexicon) });
const listeners = {
  Whisper: { whisper: { encoder: at('whisper-base.en-encoder.int8.onnx'), decoder: at('whisper-base.en-decoder.int8.onnx'), tokens: at('whisper-base.en-tokens.txt') } },
  Moonshine: { moonshine: { encoder: at('moonshine-encoder_model.ort'), decoder: at('moonshine-decoder_model_merged.ort'), tokens: at('moonshine-tokens.txt') } },
};
// Heart, and Emma, who is read with the British word list: their numbers in Kokoro, as in voice_local.rs.
for (const [voice, sid, lexicon] of [['Kokoro, American', 3, 'kokoro-lexicon-us-en.txt'], ['Kokoro, British', 21, 'kokoro-lexicon-gb-en.txt']]) {
  const audio = join(out, `${sid}.wav`);
  const spoke = await ask(voice, { op: 'speak', text: TEXT, voice: sid, speed: 1, kokoro: kokoro(lexicon), out: audio }, (a) => a.seconds > 1 && a.seconds < 15, (a) => `${a.seconds} s of sound`);
  const heard = join(out, `${sid}-16k.wav`);
  if (!spoke) continue;
  to16k(audio, heard);
  for (const [name, files] of Object.entries(listeners)) {
    await ask(`${name} hears it`, { op: 'transcribe', audio: heard, vad: at('silero_vad.onnx'), language: 'en', ...files }, (a) => words(written(a)) === words(TEXT), (a) => `"${written(a)}"`);
  }
}
child.stdin.end();
process.exitCode = failures > 0 ? 1 : 0;

// Speaks with the voice program exactly as Mobius does (its own published files, requests on stdin), so Mobius's voice
// is run on Windows and macOS too, not only built there. Prints how long each line took, its takes and slips, and the
// program's memory; fails when a line cannot be read or comes out wrong.
//   node scripts/voice-nano-check.mjs <mobius-voice> <folder with nano-* files> <moonshine folder>
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, statSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';

const [exe, nano, ears] = process.argv.slice(2);
if (!exe || !nano || !ears) throw new Error('usage: voice-nano-check.mjs <mobius-voice> <nano folder> <moonshine folder>');
const LINES = [
  'Okay, I found three files from last week. Want me to open the newest one?',
  'I moved your dentist appointment to Tuesday at nine, and I let them know.',
  'There are three new messages, and one of them looks important.',
  'It might rain this afternoon, so you may want to take a coat.',
];
const child = spawn(exe, [], { stdio: ['pipe', 'pipe', 'inherit'] });
const waiting = new Map();
createInterface({ input: child.stdout }).on('line', (line) => {
  const answer = JSON.parse(line);
  waiting.get(answer.id)?.(answer);
});
child.on('exit', (code) => { for (const done of waiting.values()) done({ ok: false, error: `the program ended (${code})` }); });
let id = 0;
const ask = (request) => new Promise((done) => {
  id += 1;
  waiting.set(id, done);
  child.stdin.write(`${JSON.stringify({ id, ...request })}\n`);
});
const memory = () => {
  const kb = process.platform === 'win32'
    ? Number(execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${child.pid}).PeakWorkingSet64`], { encoding: 'utf8' })) / 1024
    : Number(execFileSync('ps', ['-o', 'rss=', '-p', String(child.pid)], { encoding: 'utf8' }));
  return Math.round(kb / 1024);
};

// The published program still reads the files of voice-0.5.0 until 0.8.0's are pinned.
const at = (name) => join(nano, name);
const files = existsSync(at('nano-weights.bin'))
  ? { embeddings: at('nano-embeddings.f16'), language: at('nano-language.onnx'), before: at('nano-before.onnx'), step: at('nano-step.onnx'), after: at('nano-after.onnx'), tokenizer: at('nano-tokenizer.json') }
  : { embed: at('nano-embed_tokens_fp16.onnx'), lm: at('nano-language_model_q4f16.onnx'), decoder: at('nano-conditional_decoder_q4.onnx'), tokenizer: at('nano-tokenizer.json') };
const check = { encoder: join(ears, 'encoder_model.ort'), decoder: join(ears, 'decoder_model_merged.ort'), tokens: join(ears, 'tokens.txt') };
const out = mkdtempSync(join(tmpdir(), 'mobius-nano-'));
let failures = 0;
for (const listening of [false, true]) {
  for (const [n, text] of LINES.entries()) {
    const wav = join(out, `${listening}-${n}.wav`);
    const started = performance.now();
    const answer = await ask({ op: 'speak', text, nano: files, speaker: join(nano, 'nano-studio.nanovoice'), out: wav, ...(listening ? { check } : {}) });
    const seconds = (performance.now() - started) / 1000;
    const good = answer.ok && answer.seconds > 1 && answer.seconds < 15 && statSync(wav).size > 40_000 && answer.slips <= 2;
    if (!good) failures += 1;
    console.log(`${good ? 'ok  ' : 'FAIL'} ${listening ? 'listening back' : 'plain         '} line ${n + 1}: ${seconds.toFixed(2)} s for ${answer.seconds ?? '?'} s of sound, ${answer.takes ?? '?'} takes, ${answer.slips ?? '?'} slips${answer.error ? `, ${answer.error}` : ''}`);
  }
  console.log(`memory ${listening ? 'with listening back' : 'speaking'}: ${memory()} MB`);
}
child.stdin.end();
process.exitCode = failures > 0 ? 1 : 0;

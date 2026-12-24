// How fast the voice program speaks, and in how much memory, on this computer. It plays nothing.
//   node scripts/voice-pace.mjs <mobius-voice program> <folder with the nano-* files> [threads ...]
// Four lines, from one word to a paragraph, three times over; the first round warms up and the quickest of the others
// counts. Give several thread counts to compare them (docs/design/voice-models.md has the numbers so far).
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const LINES = [
  'Ready.',
  'I moved your dentist appointment to Tuesday.',
  'There are three new messages, and one of them looks important. Do you want me to read it out?',
  'It might rain this afternoon, so you may want to take a coat. The train at five is still on time, and your meeting with the design team has moved to Thursday at ten, so there is time for lunch before it starts.',
];
const [program, folder, ...counts] = process.argv.slice(2);
if (!program || !folder) {
  console.error('node scripts/voice-pace.mjs <mobius-voice program> <folder with the nano-* files> [threads ...]');
  process.exit(1);
}
const at = (name) => join(folder, name);
const nano = {
  embeddings: at('nano-embeddings.f16'),
  language: at('nano-language.onnx'),
  before: at('nano-before.onnx'),
  // The quicker one when it is there (voice 0.8.2), as Mobius does.
  step: at(existsSync(at('nano-step-quick.onnx')) ? 'nano-step-quick.onnx' : 'nano-step.onnx'),
  after: at('nano-after.onnx'),
  tokenizer: at('nano-tokenizer.json'),
};
const out = join(tmpdir(), `voice-pace-${process.pid}.wav`);

/** The most memory the program has used, and what it holds now, in MB. */
function memory(pid) {
  if (process.platform === 'win32') {
    const asked = `$p = Get-Process -Id ${pid}; '{0:0} {1:0}' -f ($p.PeakWorkingSet64 / 1MB), ($p.PrivateMemorySize64 / 1MB)`;
    return execFileSync('powershell', ['-NoProfile', '-Command', asked], { encoding: 'utf8' }).trim().split(' ');
  }
  if (process.platform !== 'linux') return ['?', '?'];
  const status = execFileSync('cat', [`/proc/${pid}/status`], { encoding: 'utf8' });
  return ['VmHWM', 'RssAnon'].map((k) => Math.round(Number(new RegExp(`${k}:\\s+(\\d+)`).exec(status)?.[1]) / 1024));
}

async function pace(threads) {
  const env = threads ? { ...process.env, MOBIUS_VOICE_THREADS: threads } : process.env;
  const child = spawn(program, [], { stdio: ['pipe', 'pipe', 'ignore'], env });
  let answered = () => {};
  createInterface({ input: child.stdout }).on('line', (line) => answered(JSON.parse(line)));
  const speak = (text) =>
    new Promise((resolve) => {
      answered = resolve;
      child.stdin.write(`${JSON.stringify({ id: 1, op: 'speak', text, nano, speaker: at('nano-studio.nanovoice'), seed: 7, out })}\n`);
    });
  const best = LINES.map(() => ({ took: Infinity, sound: 0 }));
  let first = 0;
  for (let round = 0; round < 3; round++) {
    for (const [i, text] of LINES.entries()) {
      const from = performance.now();
      const answer = await speak(text);
      if (!answer.ok) throw new Error(answer.error);
      const took = (performance.now() - from) / 1000;
      first ||= took;
      if (round && took < best[i].took) best[i] = { took, sound: answer.seconds };
    }
  }
  const [peak, held] = memory(child.pid);
  child.stdin.end();
  const rows = best.map(({ took, sound }) => `${took.toFixed(2)}/${sound.toFixed(1)}`).join('  ');
  console.log(`${(threads ? `${threads} threads` : 'as it comes').padEnd(12)} first ${first.toFixed(2)}  then ${rows} (seconds/sound)  peak ${peak} MB, holds ${held} MB`);
}

for (const threads of counts.length ? [undefined, ...counts] : [undefined]) await pace(threads);
rmSync(out, { force: true });

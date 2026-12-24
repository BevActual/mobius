// Plays the Live game bench with a decision model: a model that writes nothing, and only picks one of the moves it is
// given. Each step lists the moves the way Mobius Live could (every control on the page, the arrow keys, or "where is
// it in the picture"), asks the model once, and does what it picked.
//
//   node scripts/live-bench/decision/play.mjs <out.json> --worker <program> <model.gguf> <mmproj.gguf> [options]
//   node scripts/live-bench/decision/play.mjs <out.json> --http http://127.0.0.1:9931 [options]
//
//   --worker   SenseNova-Decision's own runtime, with runtime.patch, kept running with one JSON request a line.
//   --http     A llama-server with a decision model it knows; asked at /v1/systemone.
//   --games    Which games, in order (lights,lights-drawn,sums,maze,menus,inventory).
//   --seed     The bench page's rounds (7).
//   --step     Count every step as this many milliseconds instead of its real time: for a slow computer without a
//              graphics card, where only whether the moves are right can be measured.
//   --limit    Give a game up after this many moves (60).
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const [out, ...args] = process.argv.slice(2);
const option = (name, otherwise) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : otherwise);
const http = option('http');
const step = option('step') && Number(option('step'));
const limit = Number(option('limit', 60));
const games = option('games', 'lights,lights-drawn,sums,maze,menus,inventory').split(',');
const page = pathToFileURL(fileURLToPath(new URL('../index.html', import.meta.url)));
page.search = new URLSearchParams({ seed: option('seed', '7'), model: option('name', 'decision model'), release: 'none' });

/** Asks the model running as a program of its own: a request a line in, an answer a line out. */
async function worker(program, ...files) {
  const child = spawn(program, [...files, '--worker'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = [];
  const next = () => new Promise((resolve) => waiting.push(resolve));
  createInterface({ input: child.stdout }).on('line', (line) => waiting.shift()?.(JSON.parse(line)));
  child.on('exit', (code) => waiting.forEach((resolve) => resolve({ error: `the model's program ended (${code})` })));
  const ready = await next();
  if (!ready.ready) throw new Error(ready.error);
  return {
    async ask(request) {
      const answer = next();
      child.stdin.write(`${JSON.stringify(request)}\n`);
      const said = await answer;
      if (said.error) throw new Error(said.error);
      return said;
    },
    end: () => child.kill(),
  };
}

const server = (address) => ({
  async ask(request) {
    const reply = await fetch(`${address}/v1/systemone`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request) });
    if (!reply.ok) throw new Error(await reply.text());
    return reply.json();
  },
  end() {},
});

const at = args.indexOf('--worker');
const model = http ? server(http) : await worker(...args.slice(at + 1, at + 4));
const browser = await chromium.launch();
const tab = await browser.newPage({ viewport: { width: 1280, height: 800 } });
if (step) await tab.clock.install({ time: 0 });
await tab.goto(page.href);
if (step) await tab.clock.pauseAt(1000);

/** The page's controls as Live's outline names them: what each is, its name, and its state. */
const controls = () => tab.evaluate(() => [...document.querySelectorAll('button, input')].map((control, i) => {
  control.dataset.control = i;
  const isTab = control.getAttribute('role') === 'tab';
  const isBox = control.type === 'checkbox';
  const role = isTab ? 'tab' : isBox ? 'check box' : control.tagName === 'INPUT' ? 'edit' : 'button';
  const state = isTab ? (control.getAttribute('aria-selected') === 'true' ? 'open' : '') : isBox ? (control.checked ? 'on' : 'off') : '';
  const name = (control.getAttribute('aria-label') ?? control.closest('label')?.textContent ?? control.textContent).trim();
  return { id: `c${i}`, role, name, said: `${role} "${name}"${state && ` (${state})`}`, inGame: Boolean(control.closest('#board')) };
}));
const text = (selector) => tab.locator(selector).textContent();
const picture = async () => `data:image/png;base64,${(await tab.locator('canvas').screenshot()).toString('base64')}`;
const result = (game) => tab.evaluate((id) => JSON.parse(document.querySelector('#json').textContent || '{"games":[]}').games.find((g) => g.game === id), game);

// Each kind of step: the question to ask, and how to do what was picked. `tried` holds the moves already made this
// round, which are not offered again: Live sees that they changed nothing.
const KINDS = {
  async click(task, done, tried) {
    const all = await controls();
    const offered = all.filter((c) => c.role !== 'edit' && !tried.has(c.id));
    return {
      request: {
        state: { goal: task, window: all.map((c) => c.said), 'done so far': done.slice(-8) },
        questions: { move: { type: 'choice', instructions: 'Which control should be clicked next to reach the goal?', criteria: Object.fromEntries(offered.map((c) => [c.id, `Click ${c.said}`])) } },
      },
      async act({ choice }) {
        const control = all.find((c) => c.id === choice);
        if (control.role === 'tab') tried.clear();
        tried.add(choice);
        // A button outside the game would start another one or clear the results: counted as a wasted step.
        if (control.inGame) await tab.locator(`[data-control="${choice.slice(1)}"]`).click();
        return `clicked ${control.said}${control.inGame ? '' : ', outside the game'}`;
      },
    };
  },
  async spot(task, done, tried) {
    const board = await tab.locator('canvas').boundingBox();
    const state = `${task}\nDone so far: ${done.slice(-8).join(', ') || 'nothing'}`;
    if (!http) {
      return {
        request: { state, images: [await picture()], questions: { move: { type: 'bbox', instructions: 'The yellow square', image: 0 } } },
        async act({ bbox }) {
          const x = board.x + (board.width * (bbox.x1 + bbox.x2)) / 2;
          const y = board.y + (board.height * (bbox.y1 + bbox.y2)) / 2;
          await tab.mouse.click(x, y);
          return `clicked ${Math.round(x)},${Math.round(y)}`;
        },
      };
    }
    // Models without a "where is it" answer pick a square by its row and column.
    const squares = Array.from({ length: 25 }, (_, i) => ({ id: `s${i}`, row: Math.floor(i / 5), column: i % 5 }));
    const criteria = Object.fromEntries(squares.filter((s) => !tried.has(s.id)).map((s) => [s.id, `Row ${s.row + 1} from the top, column ${s.column + 1} from the left`]));
    return {
      request: { state, images: [await picture()], questions: { move: { type: 'choice', instructions: 'The picture is a board of 5 rows and 5 columns. Which square is yellow?', criteria } } },
      async act({ choice }) {
        tried.add(choice);
        const { row, column } = squares.find((s) => s.id === choice);
        await tab.mouse.click(board.x + 8 + column * 80 + 36, board.y + 8 + row * 80 + 36);
        return `clicked row ${row + 1}, column ${column + 1}`;
      },
    };
  },
  async arrow(task, done, tried) {
    const keys = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'].filter((key) => !tried.has(key));
    return {
      request: {
        state: `${task}\nDone so far: ${done.slice(-8).join(', ') || 'nothing'}`,
        images: [await picture()],
        questions: { move: { type: 'choice', instructions: 'Which arrow key moves the yellow dot one square closer to the green exit along the open path, without hitting a wall?', criteria: Object.fromEntries(keys.map((key) => [key, `Press ${key}`])) } },
      },
      async act({ choice }) {
        const before = await text('#status');
        await tab.keyboard.press(choice);
        const moved = before !== (await text('#status'));
        if (moved) tried.clear();
        else tried.add(choice);
        return `${choice}${moved ? '' : ' (wall)'}`;
      },
    };
  },
  // It can't write, so the numbers it may type are offered as a list.
  async number(task) {
    const criteria = Object.fromEntries(Array.from({ length: 120 }, (_, i) => [`n${i}`, String(i)]));
    return {
      request: { state: { goal: task, window: await text('#board div') }, questions: { move: { type: 'choice', instructions: 'Which number is the answer to type?', criteria } } },
      async act({ choice }) {
        await tab.getByLabel('Answer').fill(choice.slice(1));
        await tab.getByLabel('Answer').press('Enter');
        return `typed ${choice.slice(1)}`;
      },
    };
  },
};
const KIND_OF = { 'lights-drawn': 'spot', maze: 'arrow', sums: 'number' };

const moves = [];
for (const game of games) {
  await tab.evaluate((id) => window.liveBench.GAMES.find((g) => g.id === id) && document.querySelectorAll('#games button')[window.liveBench.GAMES.findIndex((g) => g.id === id)].click(), game);
  let task = '';
  let done = [];
  const tried = new Set();
  for (let n = 1; n <= limit && !(await result(game)); n += 1) {
    const now = await text('#task');
    if (now !== task) {
      task = now;
      done = [];
      tried.clear();
    }
    const { request, act } = await KINDS[KIND_OF[game] ?? 'click'](task, done, tried);
    const asked = performance.now();
    const { answers, usage } = await model.ask(request);
    const ms = Math.round(performance.now() - asked);
    if (step) await tab.clock.runFor(step);
    const did = await act(answers.move);
    done.push(did);
    const sure = answers.move.probabilities?.[answers.move.choice] ?? answers.move.confidence;
    moves.push({ game, task, did, sure, ms, tokens: usage.input_tokens });
    console.log(`${game} ${n} | ${task.slice(0, 60)} | ${did} | ${sure?.toFixed(2)} | ${ms} ms, ${usage.input_tokens} tokens`);
  }
  const ended = await result(game);
  console.log(ended ? `== ${game}: score ${ended.score}, ${ended.right}/${ended.steps} right, ${ended.slips} slips, median step ${ended.median_step_ms} ms` : `== ${game}: given up after ${limit} moves`);
}
writeFileSync(out, JSON.stringify({ results: JSON.parse((await text('#json')) || '{"games":[]}'), moves }, null, 1));
await browser.close();
model.end();

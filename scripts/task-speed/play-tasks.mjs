// Games made and changed by words in Play (run.mjs --play). Each is judged by what is in its files and, when
// MOBIUS_PLAY names the engine's program (crates/mobius-play), by the engine playing it.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const STARTS = path.resolve(import.meta.dirname, '..', '..', 'crates', 'mobius-play', 'world', 'games');
const json = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const list = (dir) => { try { return fs.readdirSync(dir).filter((n) => n.endsWith('.json')); } catch { return []; } };

/** A finished game put in the workspace, as Play starts one. */
export function putGame(ws, from, name) {
  const beside = path.join(ws, 'play', 'Games', `${name} files`);
  fs.mkdirSync(path.dirname(beside), { recursive: true });
  // Lantern Trail is made of Lantern Island's kinds, models and sounds (play_world::starts).
  if (from === 'lantern-trail') for (const part of ['kinds', 'models', 'sounds']) fs.cpSync(path.join(STARTS, 'lantern-island', part), path.join(beside, part), { recursive: true });
  fs.cpSync(path.join(STARTS, from), beside, { recursive: true });
  fs.renameSync(path.join(beside, 'game.json'), path.join(ws, 'play', 'Games', `${name}.json`));
}
function games(ws) {
  const found = [];
  const root = path.join(ws, 'play');
  for (const folder of fs.existsSync(root) ? fs.readdirSync(root) : []) for (const page of list(path.join(root, folder))) {
    const at = path.join(root, folder, page), beside = at.replace(/\.json$/, ' files');
    const things = (dir) => list(path.join(dir, 'squares')).flatMap((n) => json(path.join(dir, 'squares', n))?.things ?? []);
    const levels = fs.existsSync(path.join(beside, 'levels')) ? fs.readdirSync(path.join(beside, 'levels')) : [];
    found.push({
      name: page.slice(0, -5), at, beside, game: json(at) ?? {}, rules: json(path.join(beside, 'rules.json'))?.rules ?? [],
      kinds: Object.fromEntries(list(path.join(beside, 'kinds')).map((n) => [n.slice(0, -5), json(path.join(beside, 'kinds', n)) ?? {}])),
      things: things(beside), levels: Object.fromEntries(levels.map((l) => [l, { ...json(path.join(beside, 'levels', l, 'level.json')), things: things(path.join(beside, 'levels', l)) }])),
    });
  }
  return found;
}
/** The engine plays it: null when it is won, or what went wrong. */
function played(g) {
  const program = process.env.MOBIUS_PLAY;
  if (!program) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'play-task-'));
  try {
    fs.cpSync(g.beside, dir, { recursive: true });
    fs.copyFileSync(g.at, path.join(dir, 'game.json'));
    const ran = spawnSync(program, [dir, '--try'], { encoding: 'utf8', timeout: 60_000 });
    return ran.status === 0 ? null : `the engine could not win it: ${`${ran.stdout}${ran.stderr}`.trim().slice(0, 300)}`;
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const told = (words, path, more = '') => `${words}\n\nIn the game play/${path}. Read skills.read app:play first, change only what was asked, and use play.check at the end${more}.`;

export function playTasks({ ok }) {
  const trail = (ws) => putGame(ws, 'lantern-trail', 'Trail');
  const mine = (ws) => games(ws).find((g) => g.name === 'Trail');
  const win = (g) => { const why = played(g); return ok(!why, why); };
  return [
    {
      id: 'play-new', kind: 'make a game', apps: ['play'], play: true, target_ms: 90_000,
      say: 'Make a game: A fox who collects acorns before the snow comes\n\nThe game is for Play. Read skills.read app:play first and work in its order. Put it in play/Games/ under a short name of its own.',
      seed() {},
      check(ws) {
        const all = games(ws);
        if (all.length !== 1) return ok(false, `${all.length} games, not 1`);
        const [g] = all, kind = Object.keys(g.kinds).find((k) => /acorn/i.test(k) || /acorn/i.test(g.kinds[k].name ?? ''));
        if (!kind) return ok(false, 'there is no acorn');
        const many = [g, ...Object.values(g.levels)].flatMap((l) => l.things).filter((t) => t.kind === kind).length;
        if (many < 4) return ok(false, `${many} acorns, not 4 or more`);
        if (!JSON.stringify(g.rules).includes(`"${kind}"`)) return ok(false, 'no rule is about the acorns');
        return win(g);
      },
    },
    {
      id: 'play-flee', kind: 'change who is in a game', apps: ['play'], play: true, target_ms: 20_000, seed: trail,
      say: told('Make the shades run away from me instead of chasing me.', 'Games/Trail.json'),
      check(ws) {
        const g = mine(ws);
        if (g?.kinds.shade?.mind?.then !== 'flees') return ok(false, `a shade that sees you ${g?.kinds.shade?.mind?.then}`);
        return win(g);
      },
    },
    {
      id: 'play-hearts', kind: 'change a game', apps: ['play'], play: true, target_ms: 20_000, seed: trail,
      say: told('Give me five hearts, and make me jump a bit higher.', 'Games/Trail.json'),
      check(ws) {
        const g = mine(ws), was = json(path.join(STARTS, 'lantern-trail', 'game.json'));
        if (g?.game.hearts !== 5) return ok(false, `${g?.game.hearts} hearts, not 5`);
        if (!(g.game.moves.jump > was.moves.jump && g.game.moves.jump <= 2.5)) return ok(false, `it jumps ${g.game.moves.jump} m, from ${was.moves.jump}`);
        return win(g);
      },
    },
    {
      id: 'play-more', kind: 'add to a game', apps: ['play'], play: true, target_ms: 40_000, seed: trail,
      say: told('Add two more shades to Snow Harbor.', 'Games/Trail.json', ', and play.try if what has to be reached is different'),
      check(ws) {
        const shades = (l) => l?.things.filter((t) => t.kind === 'shade').length ?? 0;
        const was = list(path.join(STARTS, 'lantern-trail/levels/snow-harbor/squares')).flatMap((n) => json(path.join(STARTS, 'lantern-trail/levels/snow-harbor/squares', n)).things).filter((t) => t.kind === 'shade').length;
        const g = mine(ws), now = shades(g?.levels['snow-harbor']);
        if (now !== was + 2) return ok(false, `${now} shades in Snow Harbor, not ${was + 2}`);
        return win(g);
      },
    },
  ];
}

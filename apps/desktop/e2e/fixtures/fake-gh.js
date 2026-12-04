// A stand-in for the GitHub CLI (gh) in Code's pull request tests: one open pull request, its line comment, and what
// is posted written to $FAKE_GH_POSTS (one JSON line each), which later answers show.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
const args = process.argv.slice(2);
const posts = process.env.FAKE_GH_POSTS;
const posted = () => { try { return fs.readFileSync(posts, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const out = (v) => process.stdout.write(typeof v === 'string' ? v : JSON.stringify(v));
const pr = { number: 7, title: 'Split cents exactly', author: { login: 'sam' }, headRefName: 'fix/cents', isDraft: false, updatedAt: new Date().toISOString(), reviewDecision: 'REVIEW_REQUIRED' };
const is = (...a) => a.every((x, i) => args[i] === x);
if (is('pr', 'list')) out([pr]);
else if (is('pr', 'view')) out({ ...pr, body: 'Shares now add back to the **total**.', baseRefName: 'main', url: 'https://github.com/example/app/pull/7', state: 'OPEN', additions: 1, deletions: 1,
  comments: posted().filter((p) => p.path.includes('/issues/')).map((p) => ({ author: { login: 'me' }, body: p.body, createdAt: new Date().toISOString() })), reviews: [] });
else if (is('pr', 'diff')) out('diff --git a/src/budget.js b/src/budget.js\n--- a/src/budget.js\n+++ b/src/budget.js\n@@ -3,3 +3,3 @@ export function splitTotal(total, people) {\n   const cents = Math.round(total * 100)\n-  const each = cents / people\n+  const each = Math.floor(cents / people)\n   return 1\n');
else if (is('api') && args[1] !== '--method') out([{ id: 11, path: 'src/budget.js', line: 4, body: 'Why floor here?', user: { login: 'sam' }, created_at: new Date().toISOString(), in_reply_to_id: null },
  ...posted().filter((p) => p.path.includes('/replies')).map((p, i) => ({ id: 100 + i, path: 'src/budget.js', line: 4, body: p.body, user: { login: 'me' }, created_at: new Date().toISOString(), in_reply_to_id: 11 }))]);
else if (is('api', '--method', 'POST')) { const body = JSON.parse(fs.readFileSync(0, 'utf8')).body; fs.appendFileSync(posts, JSON.stringify({ path: args[3], body }) + '\n'); out({}); }
else if (is('pr', 'checkout')) { execFileSync('git', ['checkout', '-q', '-b', 'fix/cents']); }
else { process.stderr.write(`fake gh: ${args.join(' ')}\n`); process.exit(1); }

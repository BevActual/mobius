import { describe, expect, it } from 'vitest';
import { MAX_CONTEXT_ITEM_CHARS, type CodeProblem } from '@mobius/shared';
import { FIX_TRIES, codeFromAnswer, failureLine, fitIndent, fixPrompt, indentAt, inlinePrompt, inlineSpan, onlyFor, problemAt, reviewRequest, terminalFixPrompt, testFixPrompt } from './code-mobius';

const p = (o: Partial<CodeProblem>): CodeProblem => ({ line: 0, character: 0, endLine: 0, endCharacter: 1, severity: 'error', message: 'x', ...o });

describe('Code asks Mobius', () => {
  it('asks for a fix with the problem and its place, quoting a message of many lines', () => {
    const prompt = fixPrompt('site', 'src/a.ts', p({ line: 1, character: 6, message: "Type 'string' is not assignable\nto type 'number'.", source: 'ts', code: 2322 }));
    expect(prompt).toBe([
      'Fix this error in src/a.ts of the Code project "site", line 2, column 7 (ts 2322):',
      '',
      "> Type 'string' is not assignable\n> to type 'number'.",
      '',
      'Change only what the fix needs, and say in a line what was wrong.',
    ].join('\n'));
    expect(fixPrompt('site', 'a.py', p({ severity: 'warning' }))).toContain('Fix this warning in a.py');
  });

  it('asks for a review with the diff attached, saying when it was cut, and never to change files', () => {
    const { prompt, item } = reviewRequest('site', 'main', 'diff --git a/a b/a\n-x\n+y\n', true);
    expect(prompt).toContain('Review my changes in the Code project "site" on the branch main');
    expect(prompt).toContain('The diff was cut for length');
    expect(prompt).toContain('Do not change any files.');
    expect(item).toEqual({ kind: 'file', title: 'Changes since the last commit', source: 'site (git diff)', text: 'diff --git a/a b/a\n-x\n+y\n' });
    expect(reviewRequest('site', '', 'd', false).prompt).not.toContain('cut for length');
  });

  it('finds the problem at the caret, else the worst on its line', () => {
    const warn = p({ line: 3, character: 2, endLine: 3, endCharacter: 6, severity: 'warning' });
    const err = p({ line: 3, character: 10, endLine: 3, endCharacter: 14 });
    expect(problemAt([warn, err], 3, 4)).toBe(warn);
    expect(problemAt([warn, err], 3, 20)).toBe(err);
    expect(problemAt([warn, err], 4, 0)).toBeNull();
  });
});

describe('Edit with Mobius', () => {
  const text = 'function a() {\n  return 1;\n}\n\n  \nend';
  it('takes the whole lines a selection touches, or the caret line', () => {
    expect(inlineSpan(text, 17, 20)).toEqual({ from: 15, to: 26, first: 1, last: 1, blank: false });
    expect(inlineSpan(text, 3, 18)).toEqual({ from: 0, to: 26, first: 0, last: 1, blank: false });
    // Ending at the start of a line leaves that line out.
    expect(inlineSpan(text, 0, 15)).toEqual({ from: 0, to: 14, first: 0, last: 0, blank: false });
    expect(inlineSpan(text, 31, 31)).toEqual({ from: 30, to: 32, first: 4, last: 4, blank: true });
    expect(inlineSpan('', 0, 0)).toEqual({ from: 0, to: 0, first: 0, last: 0, blank: true });
  });

  it('asks to edit the lines, or to write code at a place, for the code alone', () => {
    const edit = inlinePrompt({ project: 'site', path: 'src/a.ts', lang: 'ts', span: inlineSpan(text, 17, 20), was: '  return 1;', ask: ' return two ' });
    expect(edit).toBe([
      'Edit line 2 of src/a.ts in the Code project "site" (the file is attached):',
      '',
      'return two',
      '',
      'The lines now:',
      '```ts',
      '  return 1;',
      '```',
      '',
      'Answer with only the new code for those lines, in one ```ts block, indented as the file is. Do not change any files, and add no other words.',
    ].join('\n'));
    const write = inlinePrompt({ project: 'site', path: 'a.py', lang: 'python', span: inlineSpan(text, 31, 31), was: '  ', ask: 'a loop' });
    expect(write).toContain('Write code for a.py of the Code project "site", to go at line 5');
    expect(write).toContain('new code for that place');
    expect(write).not.toContain('The lines now');
  });

  it('reads the code from the first fenced block, or the whole answer', () => {
    expect(codeFromAnswer('Here:\n```ts\n  return 2;\n```\nDone.')).toBe('  return 2;');
    expect(codeFromAnswer('```\na\n\nb\n\n```')).toBe('a\n\nb');
    expect(codeFromAnswer('~~~py\nx = 1\n~~~')).toBe('x = 1');
    expect(codeFromAnswer('```js\nunclosed\n')).toBe('unclosed');
    expect(codeFromAnswer('\n\n  return 3;\n')).toBe('  return 3;');
  });

  it('indents code the model wrote from the left edge', () => {
    expect(fitIndent('if (x) {\n  y();\n}', '    ')).toBe('    if (x) {\n      y();\n    }');
    expect(fitIndent('    kept();', '    ')).toBe('    kept();');
    expect(fitIndent('a\n\nb', '  ')).toBe('  a\n\n  b');
    expect(fitIndent('top()', '')).toBe('top()');
    expect(indentAt(text, inlineSpan(text, 17, 17))).toBe('  ');
    // A blank line keeps its own spaces; an empty one takes the nearest line above's.
    expect(indentAt(text, inlineSpan(text, 31, 31))).toBe('  ');
    expect(indentAt('  x\n\n', inlineSpan('  x\n\n', 4, 4))).toBe('  ');
  });
});

describe('Fix with Mobius on failing tests and terminal commands', () => {
  const fails = [
    { name: 'sum › adds two', file: 'tests/sum.test.ts', line: 4, message: 'expected 3 to be 4' },
    { name: null, file: 'src/a.ts', line: 3, message: "Cannot find name 'x'. (TS2304)" },
    { name: 'sum › adds two', file: 'tests/sum.test.ts', line: 9, message: 'again' },
  ];

  it('lists each failure as name - file:line - message', () => {
    expect(failureLine(fails[0]!)).toBe('sum › adds two - tests/sum.test.ts:4 - expected 3 to be 4');
    expect(failureLine({ name: 'TestA', file: null, line: null, message: '' })).toBe('TestA');
    expect(onlyFor(fails)).toEqual(['sum › adds two', 'src/a.ts']);
  });

  it('asks for a capped loop that narrows with only, then runs the whole suite', () => {
    const p = testFixPrompt('planner', fails);
    expect(p).toContain('The tests of the Code project "planner" fail. Failing:\n- sum › adds two - tests/sum.test.ts:4');
    expect(p).toContain('code.test with only ["sum › adds two","src/a.ts"]');
    expect(p).toContain(`Stop after ${FIX_TRIES} failed runs`);
    expect(testFixPrompt('planner', [])).toContain('Run code.test to see what fails.');
  });

  it('sends a failed terminal command with its output attached, never asking to type into the terminal', () => {
    const { prompt, item } = terminalFixPrompt('npm run build', 'code/planner/web', 2, 'x'.repeat(30_000));
    expect(prompt).toContain('with exit code 2, run in ~/code/planner/web');
    expect(prompt).toContain('Code project "planner"');
    expect(prompt).toContain('You cannot type into my terminal');
    expect(item.kind).toBe('file');
    expect(item.source).toBe('terminal/code/planner/web');
    expect(item.text.length).toBeLessThanOrEqual(MAX_CONTEXT_ITEM_CHARS);
    expect(terminalFixPrompt('make', '', null, 'no').prompt).toContain('ask me to run the command again with code.run');
  });
});

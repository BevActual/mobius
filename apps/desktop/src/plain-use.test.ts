import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { plainUse } from './common/work/actions';
import { toolLabel } from './mobius/activity';

describe('an approval card says what a tool would do, never its code name', () => {
  it('in a sentence where there is one', () => {
    expect(plainUse('clock.now', {})).toBe('check the time');
  });
  it('and there is one for every tool of Mobius\'s own', () => {
    const tools = fs.readFileSync(path.resolve(__dirname, '../../../crates/mobius-host/tests/agent-tools.txt'), 'utf8').split(/\r?\n/).filter((l) => l && !l.startsWith('#'));
    expect(tools.length).toBeGreaterThan(50);
    expect(tools.filter((t) => /^use (the .* tool )?“/.test(plainUse(t, {})))).toEqual([]);
    expect(tools.filter((t) => toolLabel(t, {}) === 'Working')).toEqual([]);
  });
  it('a tool from an MCP server is named by what it is and where it comes from', () => {
    expect(plainUse('mcp.fake.echo', {})).toBe('use “echo” from the fake server');
  });
  it('any other tool is named without its dots', () => {
    expect(plainUse('demo.big_echo', {})).toBe('use the demo tool “big echo”');
    expect(plainUse('lookup', {})).toBe('use “lookup”');
  });
});

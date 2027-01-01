import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { pastAction, plainUse, siteAsk } from './common/work/actions';
import { toolLabel } from './mobius/activity';

describe('what Mobius asks about a website', () => {
  const site = 'https://claims.example/new';
  it('is the site and its files once, and what goes before a final step', () => {
    expect(siteAsk('browser.act', { site, files: ['files/Train.pdf'] })).toMatchObject({ final: false, title: 'Use claims.example?', files: [{ name: 'Train.pdf', path: 'files/Train.pdf' }], go: 'Allow for this job' });
    expect(siteAsk('browser.act', { site }, false)?.go).toBe('Allow once');
    expect(siteAsk('browser.commit', { site, control: 'Send claim', ask: 'Send this claim', to: 'Northfield', details: [{ label: 'Train', value: '$9' }, 'x'] })).toMatchObject({ final: true, title: 'Send this claim?', go: 'Send claim', to: 'Northfield', details: [{ label: 'Train', value: '$9' }] });
    expect(siteAsk('browser.commit', { site, control: 'x'.repeat(50) })).toMatchObject({ go: 'Yes, go ahead' });
    expect(siteAsk('files.read', { path: 'a' })).toBeNull();
  });
  it('says what was done there in words', () => {
    const steps = (...does: string[]) => ({ site, steps: does.map((d) => ({ do: d })) });
    expect(pastAction('browser.act', steps('fill', 'pick', 'press'))).toBe('Filled in 2 things on claims.example');
    expect(pastAction('browser.act', steps('press'))).toBe('Clicked on claims.example');
    expect(pastAction('browser.commit', { site, control: 'Send claim' })).toBe('Pressed “Send claim” on claims.example');
  });
});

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

import { describe, expect, it } from 'vitest';
import { setLocaleForTests } from '../../dates';
import { isRule, readRule, ruleWords, writeRule } from './calendar-rule';

describe('custom event repeats', () => {
  it('reads and writes the rule the host keeps', () => {
    expect(readRule('FREQ=WEEKLY;INTERVAL=2;UNTIL=20270301;BYDAY=WE,MO')).toEqual({ freq: 'WEEKLY', interval: 2, days: [0, 2], until: '2027-03-01', count: null });
    expect(writeRule({ freq: 'WEEKLY', interval: 2, days: [2, 0], until: '2027-03-01', count: null })).toBe('FREQ=WEEKLY;INTERVAL=2;UNTIL=20270301;BYDAY=MO,WE');
    expect(writeRule({ freq: 'MONTHLY', interval: 1, days: [1], until: '2027-03-01', count: 6 })).toBe('FREQ=MONTHLY;COUNT=6');
    expect(readRule('FREQ=WEEKLY;BYMONTHDAY=1')).toBeNull();
    expect(readRule('FREQ=HOURLY')).toBeNull();
    expect(isRule('FREQ=DAILY')).toBe(true);
    expect(isRule('weekly')).toBe(false);
  });
  it('says it in words', () => {
    setLocaleForTests('en-US');
    expect(ruleWords('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE')).toBe('Every 2 weeks on Mon, Wed');
    expect(ruleWords('FREQ=MONTHLY;COUNT=6')).toBe('Every month, 6 times');
    expect(ruleWords('FREQ=DAILY;UNTIL=20270301')).toMatch(/^Every day, until .*Mar.*1.*2027/);
    setLocaleForTests(null);
  });
});

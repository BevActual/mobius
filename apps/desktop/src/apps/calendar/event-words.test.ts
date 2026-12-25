import { describe, expect, it } from 'vitest';
import { eventSoon, eventWhen, lastsWords } from './event-words';

const now = new Date(2026, 11, 23, 9, 40);
const timed = { start: '2026-12-23T10:00', end: '2026-12-23T11:30', allDay: false };

describe('An event in words', () => {
  it('says how long it lasts', () => {
    expect(lastsWords(45)).toBe('45 min');
    expect(lastsWords(60)).toBe('1 hr');
    expect(lastsWords(90)).toBe('1 hr 30 min');
  });
  it('says the day, the hours and the length', () => {
    expect(eventWhen(timed, now).day).toContain('23');
    expect(eventWhen(timed, now).hours).toMatch(/^10:00.* to 11:30.* · 1 hr 30 min$/);
  });
  it('an all-day event ends on its last day, not the day after', () => {
    expect(eventWhen({ start: '2026-12-24', end: '2026-12-25', allDay: true }, now).day).not.toContain('25');
    expect(eventWhen({ start: '2026-12-24', end: '2026-12-27', allDay: true }, now).day).toContain('26');
  });
  it('says what is close, and nothing about what is not', () => {
    expect(eventSoon(timed, now)).toBe('In 20 min');
    expect(eventSoon(timed, new Date(2026, 11, 23, 10, 30))).toBe('Now');
    expect(eventSoon(timed, new Date(2026, 11, 23, 12, 0))).toBe('');
    expect(eventSoon(timed, new Date(2026, 11, 22, 9, 0))).toBe('');
  });
});

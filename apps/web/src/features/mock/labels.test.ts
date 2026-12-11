import { describe, expect, it } from 'vitest';
import { clock, isRunning, percent, spent } from './labels';

describe('mock test labels', () => {
  it('shows a countdown with hours only when needed', () => {
    expect(clock(0)).toBe('0:00');
    expect(clock(249)).toBe('4:09');
    expect(clock(3909)).toBe('1:05:09');
    expect(clock(-5)).toBe('0:00');
  });

  it('shows time spent in words', () => {
    expect(spent(40)).toBe('40 s');
    expect(spent(720)).toBe('12 min');
    expect(spent(3900)).toBe('1 h 5 min');
  });

  it('rounds the score to a percent', () => {
    expect(percent(26, 30)).toBe(87);
    expect(percent(0, 0)).toBe(0);
  });

  it('knows when a test is still running', () => {
    const now = Date.parse('2026-12-01T10:00:00Z');
    expect(isRunning({ finishedAt: null, deadlineAt: '2026-12-01T10:30:00Z' }, now)).toBe(true);
    expect(isRunning({ finishedAt: null, deadlineAt: '2026-12-01T09:59:00Z' }, now)).toBe(false);
    expect(
      isRunning({ finishedAt: '2026-12-01T09:50:00Z', deadlineAt: '2026-12-01T10:30:00Z' }, now),
    ).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { formatLeft, spokenLeft } from './countdown';

describe('countdown', () => {
  it('shows days, hours, minutes and seconds as needed', () => {
    expect(formatLeft(65_000)).toBe('01:05');
    expect(formatLeft(3_725_000)).toBe('01:02:05');
    expect(formatLeft(2 * 86_400_000 + 3_725_000)).toBe('2d 01:02:05');
    expect(formatLeft(-5)).toBe('00:00');
  });

  it('reads out whole minutes', () => {
    expect(spokenLeft(65_000)).toBe('2 minutes');
    expect(spokenLeft(3_600_000)).toBe('1 hour');
    expect(spokenLeft(86_400_000 + 60_000)).toBe('1 day 1 minute');
    expect(spokenLeft(0)).toBe('0 minutes');
  });
});

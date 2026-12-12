import { describe, expect, it } from 'vitest';
import { fromLocalInput, toLocalInput } from './time';

describe('event times', () => {
  it('shows an instant in the chosen zone, not the browser’s', () => {
    expect(toLocalInput('2027-01-10T12:30:00.000Z', 'Asia/Kolkata')).toBe('2027-01-10T18:00');
    expect(toLocalInput('2027-01-10T12:30:00.000Z', 'UTC')).toBe('2027-01-10T12:30');
  });

  it('reads a typed time in the chosen zone', () => {
    expect(fromLocalInput('2027-01-10T18:00', 'Asia/Kolkata')).toBe('2027-01-10T12:30:00.000Z');
    expect(fromLocalInput('2027-07-01T09:00', 'America/New_York')).toBe('2027-07-01T13:00:00.000Z');
    expect(fromLocalInput('2027-01-01T09:00', 'America/New_York')).toBe('2027-01-01T14:00:00.000Z');
  });

  it('round-trips', () => {
    for (const zone of ['Asia/Kolkata', 'Europe/London', 'Australia/Adelaide']) {
      const iso = '2027-03-28T01:30:00.000Z';
      expect(fromLocalInput(toLocalInput(iso, zone), zone)).toBe(iso);
    }
  });

  it('refuses blank and malformed values', () => {
    expect(fromLocalInput('', 'UTC')).toBeNull();
    expect(fromLocalInput('2027-01-10', 'UTC')).toBeNull();
  });
});

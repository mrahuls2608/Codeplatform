import { describe, expect, it } from 'vitest';
import { ratingChanges, starsFor } from './elo.js';

const newcomer = (userId: string, rank: number) => ({ userId, rank, rating: null, ratedBefore: 0 });

describe('ratings (section 6.4)', () => {
  it('three newcomers finishing 1st, 2nd and 3rd get +60, 0 and −60', () => {
    const changes = ratingChanges([newcomer('a', 1), newcomer('b', 2), newcomer('c', 3)]);
    expect(changes.map((c) => c.after - c.before)).toEqual([60, 0, -60]);
    expect(changes.every((c) => c.before === 1200)).toBe(true);
  });

  it('a tie counts half', () => {
    const changes = ratingChanges([newcomer('a', 1), newcomer('b', 1)]);
    expect(changes.map((c) => c.after)).toEqual([1200, 1200]);
  });

  it('K drops to 60 after five rated contests', () => {
    const [win] = ratingChanges([
      { userId: 'v', rank: 1, rating: 1200, ratedBefore: 5 },
      { userId: 'w', rank: 2, rating: 1200, ratedBefore: 5 },
    ]);
    expect(win!.after - win!.before).toBe(30);
  });

  it('beating someone stronger gains more', () => {
    const [underdog] = ratingChanges([
      { userId: 'u', rank: 1, rating: 1200, ratedBefore: 9 },
      { userId: 's', rank: 2, rating: 1600, ratedBefore: 9 },
    ]);
    expect(underdog!.after - underdog!.before).toBe(55);
  });

  it('with fewer than two participants nothing changes', () => {
    expect(ratingChanges([newcomer('solo', 1)])[0]).toMatchObject({ before: 1200, after: 1200 });
  });

  it('stars follow the table', () => {
    expect([null, 1299, 1300, 1449, 1450, 1600, 1800, 2000, 2249, 2250].map(starsFor)).toEqual([
      null,
      1,
      2,
      2,
      3,
      4,
      5,
      6,
      6,
      7,
    ]);
  });
});

/** Ratings and stars (docs/prd.md, section 6.4). */

export const START_RATING = 1200;

export type Entrant = {
  userId: string;
  /** 1-based; equal ranks are ties. */
  rank: number;
  /** Null for a first-time participant. */
  rating: number | null;
  /** Rated contests before this one. */
  ratedBefore: number;
};

export type Change = { userId: string; rank: number; before: number; after: number };

/**
 * expected = Σ 1 / (1 + 10^((r_j − r) / 400)) over every other participant
 * actual   = number ranked below + 0.5 × number tied
 * change   = round(K × (actual − expected) / (N − 1)), K = 120 for the first
 * five rated contests, 60 after. Everyone uses ratings from before the contest.
 */
export function ratingChanges(entrants: Entrant[]): Change[] {
  const n = entrants.length;
  const before = entrants.map((e) => e.rating ?? START_RATING);
  return entrants.map((e, i) => {
    if (n < 2) return { userId: e.userId, rank: e.rank, before: before[i]!, after: before[i]! };
    let expected = 0;
    let below = 0;
    let tied = 0;
    entrants.forEach((other, j) => {
      if (j === i) return;
      expected += 1 / (1 + 10 ** ((before[j]! - before[i]!) / 400));
      if (other.rank > e.rank) below += 1;
      else if (other.rank === e.rank) tied += 1;
    });
    const actual = below + 0.5 * tied;
    const k = e.ratedBefore < 5 ? 120 : 60;
    const change = Math.round((k * (actual - expected)) / (n - 1));
    return { userId: e.userId, rank: e.rank, before: before[i]!, after: before[i]! + change };
  });
}

const starFloors = [1300, 1450, 1600, 1800, 2000, 2250];

/** 1 star below 1300 … 7 stars from 2250; null when unrated. */
export function starsFor(rating: number | null): number | null {
  if (rating === null) return null;
  return 1 + starFloors.filter((floor) => rating >= floor).length;
}

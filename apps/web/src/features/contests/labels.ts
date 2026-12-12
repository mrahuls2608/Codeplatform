import type { ApiResponse } from '@/lib/api-client';

export type ContestDetail = ApiResponse<'get', '/api/v1/contests/{slug}'>;
export type ContestSummary = ApiResponse<'get', '/api/v1/contests'>['contests'][number];

export const phaseLabel: Record<ContestSummary['phase'], string> = {
  UPCOMING: 'Upcoming',
  RUNNING: 'Live',
  ENDED: 'Ended',
};

export const phaseTone = { UPCOMING: 'info', RUNNING: 'success', ENDED: 'neutral' } as const;

export const scoringLabel: Record<ContestSummary['scoring'], string> = {
  POINTS: 'Points, then time',
  PENALTY: 'Solved, then time with penalties',
};

export function placesText(c: Pick<ContestSummary, 'placesLeft' | 'registered'>) {
  if (c.placesLeft === null) return `${c.registered} registered`;
  if (c.placesLeft === 0) return 'Full';
  return `${c.placesLeft} ${c.placesLeft === 1 ? 'place' : 'places'} left`;
}

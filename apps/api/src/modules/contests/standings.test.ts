import { describe, expect, it } from 'vitest';
import { standings, type ScoredSubmit } from './standings.js';

const start = new Date('2027-01-10T18:00:00Z');
const at = (hhmm: string) => new Date(`2027-01-10T${hhmm}:00Z`);
const sub = (userId: string, position: number, time: string, verdict: ScoredSubmit['verdict']) => ({
  userId,
  position,
  receivedAt: at(time),
  verdict,
});

// The worked example in docs/prd.md, section 6.2: A is worth 100, B 200.
const example = [
  sub('priya', 1, '18:15', 'ACCEPTED'),
  sub('priya', 2, '19:00', 'ACCEPTED'),
  sub('ravi', 1, '18:12', 'WRONG_ANSWER'),
  sub('ravi', 1, '18:20', 'ACCEPTED'),
  sub('ravi', 2, '18:50', 'ACCEPTED'),
];
const points = new Map([
  [1, 100],
  [2, 200],
]);

describe('contest standings (section 6.2)', () => {
  it('points and time: Ravi first at 50:00, Priya second at 60:00', () => {
    const { items, pending } = standings({
      scoring: 'POINTS',
      startsAt: start,
      points,
      submits: example,
    });
    expect(pending).toBe(0);
    expect(items.map((i) => [i.rank, i.userId, i.points, i.lastSolvedSeconds])).toEqual([
      [1, 'ravi', 300, 50 * 60],
      [2, 'priya', 300, 60 * 60],
    ]);
  });

  it('solved and penalty: Priya first with 75, Ravi second with 90', () => {
    const { items } = standings({ scoring: 'PENALTY', startsAt: start, points, submits: example });
    expect(items.map((i) => [i.rank, i.userId, i.solved, i.penalty])).toEqual([
      [1, 'priya', 2, 75],
      [2, 'ravi', 2, 90],
    ]);
    expect(items[1]!.questions[0]).toMatchObject({
      position: 1,
      wrongAttempts: 1,
      solvedSeconds: 1200,
    });
  });

  it('ignores Submits after the first accepted one, and compile errors', () => {
    const { items } = standings({
      scoring: 'PENALTY',
      startsAt: start,
      points,
      submits: [
        sub('a', 1, '18:01', 'COMPILE_ERROR'),
        sub('a', 1, '18:05', 'ACCEPTED'),
        sub('a', 1, '18:06', 'WRONG_ANSWER'),
      ],
    });
    expect(items[0]).toMatchObject({ solved: 1, penalty: 5 });
    expect(items[0]!.questions[0]!.wrongAttempts).toBe(0);
  });

  it('exact ties share a rank and skip the next (1, 1, 3)', () => {
    const { items } = standings({
      scoring: 'POINTS',
      startsAt: start,
      points,
      submits: [
        sub('x', 1, '18:10', 'ACCEPTED'),
        sub('y', 1, '18:10', 'ACCEPTED'),
        sub('z', 1, '18:30', 'ACCEPTED'),
      ],
    });
    expect(items.map((i) => i.rank)).toEqual([1, 1, 3]);
  });

  it('a Submit waiting for its verdict is pending, and so is any after it', () => {
    const { items, pending } = standings({
      scoring: 'PENALTY',
      startsAt: start,
      points,
      submits: [
        sub('a', 1, '18:05', null),
        sub('a', 1, '18:06', 'ACCEPTED'),
        sub('b', 2, '18:07', 'WRONG_ANSWER'),
      ],
    });
    expect(pending).toBe(2);
    expect(items.find((i) => i.userId === 'a')).toMatchObject({ solved: 0 });
    expect(items.find((i) => i.userId === 'a')!.questions[0]!.pending).toBe(true);
  });

  it('people with nothing solved rank below and tie with each other', () => {
    const { items } = standings({
      scoring: 'POINTS',
      startsAt: start,
      points,
      submits: [
        sub('s', 2, '18:40', 'ACCEPTED'),
        sub('w1', 1, '18:20', 'WRONG_ANSWER'),
        sub('w2', 1, '18:25', 'WRONG_ANSWER'),
      ],
    });
    expect(items.map((i) => [i.userId, i.rank])).toEqual([
      ['s', 1],
      ['w1', 2],
      ['w2', 2],
    ]);
  });
});

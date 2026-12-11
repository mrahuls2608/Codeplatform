import type { StoredSignature } from '../db/schema/index.js';

type Difficulty = 'EASY' | 'MEDIUM' | 'HARD';

/**
 * A coding question of the starter set. `solve` is the reference answer in TypeScript: the
 * expected output of every test is computed from it, and the harness test runs `python`
 * against the same tests, so the two references check each other.
 */
export type CodingSeed = {
  title: string;
  difficulty: Difficulty;
  topics: string[];
  statement: string;
  signature: StoredSignature;
  compare?: 'EXACT' | 'UNORDERED';
  timeLimitMs?: number;
  hints: string[];
  solution: string;
  python: string;
  // The arguments differ per question; the tests check them against the signature.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  solve: (...args: any[]) => unknown;
  samples: unknown[][];
  hidden: unknown[][];
};

/** A multiple-choice question. `correct` lists the right options, counted from 0. */
export type McqSeed = {
  title: string;
  difficulty: Difficulty;
  topics: string[];
  statement: string;
  options: string[];
  correct: number[];
  explanation: string;
};

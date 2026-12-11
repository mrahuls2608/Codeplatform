import { describe, expect, it } from 'vitest';
import { argsProblem, valueProblem } from '../harness/index.js';
import { slugOf, starterSet, testsOf } from './index.js';

const topic = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const all = [...starterSet.coding, ...starterSet.mcqs];

describe('the starter question set (task 3.9)', () => {
  it('has 30 coding questions and at least 100 MCQs, with unique slugs', () => {
    expect(starterSet.coding).toHaveLength(30);
    expect(starterSet.mcqs.length).toBeGreaterThanOrEqual(100);
    const slugs = all.map((s) => slugOf(s.title));
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it('spreads coding questions over every difficulty', () => {
    const count = (d: string) => starterSet.coding.filter((s) => s.difficulty === d).length;
    expect([count('EASY'), count('MEDIUM'), count('HARD')]).toEqual([12, 12, 6]);
  });

  it.each(all.map((s) => [s.title, s] as const))('%s follows the editor’s rules', (_, s) => {
    expect(s.title.length).toBeGreaterThanOrEqual(3);
    expect(s.title.length).toBeLessThanOrEqual(120);
    expect(s.statement.trim().length).toBeGreaterThanOrEqual(20);
    expect(s.topics.length).toBeGreaterThan(0);
    expect(s.topics.length).toBeLessThanOrEqual(5);
    for (const t of s.topics) expect(t).toMatch(topic);
  });

  it.each(starterSet.coding.map((s) => [s.title, s] as const))(
    '%s: every test fits the function, and the answers fit its return type',
    (_, s) => {
      expect(s.samples.length).toBeGreaterThanOrEqual(1);
      expect(s.hidden.length).toBeGreaterThanOrEqual(2);
      expect(s.hints.length).toBeLessThanOrEqual(5);
      expect(s.solution.trim()).not.toBe('');
      for (const t of testsOf(s)) {
        expect(argsProblem(s.signature, t.args)).toBeNull();
        expect(valueProblem(s.signature.returns, t.expected)).toBeNull();
      }
    },
  );

  it.each(starterSet.mcqs.map((s) => [s.title, s] as const))(
    '%s has 2–6 options, a correct one and an explanation',
    (_, s) => {
      expect(s.options.length).toBeGreaterThanOrEqual(2);
      expect(s.options.length).toBeLessThanOrEqual(6);
      expect(new Set(s.options).size).toBe(s.options.length);
      expect(s.correct.length).toBeGreaterThan(0);
      for (const i of s.correct) expect(s.options[i]).toBeDefined();
      expect(s.explanation.trim()).not.toBe('');
    },
  );
});

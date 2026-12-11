import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import { mcqOptions, questions, tests, users } from '../db/schema/index.js';
import { recordAudit } from '../modules/admin/audit.js';
import { createSubmission } from '../modules/submissions/submissions.service.js';
import { easyCoding } from './coding-easy.js';
import { hardCoding } from './coding-hard.js';
import { mediumCoding } from './coding-medium.js';
import { mcqs } from './mcq.js';
import type { CodingSeed, McqSeed } from './types.js';

export type { CodingSeed, McqSeed } from './types.js';

/** The starter set: 30 coding questions and the MCQs (task 3.9). */
export const starterSet = {
  coding: [...easyCoding, ...mediumCoding, ...hardCoding],
  mcqs,
};

/** The same slugs the question editor makes from a title. */
export function slugOf(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
}

/** Every test of a coding question, with its expected answer worked out by the reference. */
export function testsOf(seed: CodingSeed) {
  return [...seed.samples, ...seed.hidden].map((args, i) => ({
    position: i + 1,
    isSample: i < seed.samples.length,
    args,
    expected: seed.solve(...args),
  }));
}

export type LoadResult = { added: string[]; skipped: string[] };

/**
 * Publishes every starter question whose slug is free, as the given admin, and queues the
 * Python reference of each coding question so the editor shows it accepted once a judge
 * runs it. Running it again adds nothing twice.
 */
export async function loadStarterSet(db: Database, authorId: string): Promise<LoadResult> {
  const [author] = await db.select().from(users).where(eq(users.id, authorId));
  if (author?.role !== 'ADMIN') throw new Error('The starter set is loaded by an admin.');
  const all: (CodingSeed | McqSeed)[] = [...starterSet.coding, ...starterSet.mcqs];
  const slugs = all.map((s) => slugOf(s.title));
  const taken = new Set(
    (
      await db
        .select({ slug: questions.slug })
        .from(questions)
        .where(inArray(questions.slug, slugs))
    ).map((r) => r.slug),
  );
  const result: LoadResult = { added: [], skipped: [] };
  const references: { id: string; code: string }[] = [];

  await db.transaction(async (tx) => {
    for (const seed of all) {
      const slug = slugOf(seed.title);
      if (taken.has(slug)) {
        result.skipped.push(slug);
        continue;
      }
      const coding = 'signature' in seed;
      const [row] = await tx
        .insert(questions)
        .values({
          authorId,
          type: coding ? 'CODING' : 'MCQ',
          status: 'PUBLISHED',
          slug,
          title: seed.title,
          statement: seed.statement,
          difficulty: seed.difficulty,
          topics: seed.topics,
          signature: coding ? seed.signature : null,
          compare: coding ? (seed.compare ?? 'EXACT') : 'EXACT',
          timeLimitMs: coding ? (seed.timeLimitMs ?? 2000) : 2000,
          hints: coding ? seed.hints : [],
          solution: coding ? seed.solution : seed.explanation,
          source: 'Starter set',
        })
        .returning({ id: questions.id });
      if (coding) {
        await tx.insert(tests).values(testsOf(seed).map((t) => ({ ...t, questionId: row!.id })));
        references.push({ id: row!.id, code: seed.python });
      } else {
        await tx.insert(mcqOptions).values(
          seed.options.map((body, i) => ({
            questionId: row!.id,
            position: i + 1,
            body,
            isCorrect: seed.correct.includes(i),
          })),
        );
      }
      result.added.push(slug);
    }
    await recordAudit(tx, {
      actorId: authorId,
      action: 'question.seeded',
      targetType: 'question',
      targetId: 'starter-set',
      reason: 'Loaded the starter question set',
      details: { added: result.added.length, skipped: result.skipped.length },
    });
  });

  for (const ref of references)
    await createSubmission(db, author, randomUUID(), {
      questionId: ref.id,
      attemptId: null,
      reference: true,
      mode: 'SUBMIT',
      language: 'PYTHON',
      code: ref.code,
    });
  return result;
}

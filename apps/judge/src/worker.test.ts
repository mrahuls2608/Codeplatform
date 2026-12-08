import { pino } from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { createWorker } from './worker.js';

const logger = pino({ level: 'silent' });
const fast = { idleDelayMs: 5, errorDelayMs: 5, maxErrorDelayMs: 20 };

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

describe('createWorker', () => {
  it('handles each claimed job, then waits while the queue is empty', async () => {
    const queue = [1, 2, 3];
    const handled: number[] = [];
    const worker = createWorker({
      slots: 1,
      claim: () => Promise.resolve(queue.shift() ?? null),
      handle: (job) => {
        handled.push(job);
        return Promise.resolve();
      },
      logger,
      ...fast,
    });
    const run = worker.run();
    await vi.waitFor(() => expect(handled).toEqual([1, 2, 3]));
    await worker.stop();
    await run;
  });

  it('never runs more jobs at once than it has slots', async () => {
    let active = 0;
    let most = 0;
    let next = 0;
    const worker = createWorker({
      slots: 3,
      claim: () => Promise.resolve(next < 12 ? next++ : null),
      handle: async () => {
        active += 1;
        most = Math.max(most, active);
        await new Promise((r) => setTimeout(r, 5));
        active -= 1;
      },
      logger,
      ...fast,
    });
    void worker.run();
    await vi.waitFor(() => expect(next).toBe(12));
    await worker.stop();
    expect(most).toBe(3);
    expect(active).toBe(0);
  });

  it('backs off after errors and recovers', async () => {
    let calls = 0;
    const times: number[] = [];
    const handled: string[] = [];
    const worker = createWorker({
      slots: 1,
      claim: () => {
        calls += 1;
        times.push(performance.now());
        if (calls <= 3) return Promise.reject(new Error('API down'));
        return Promise.resolve(calls === 4 ? 'job' : null);
      },
      handle: (job) => {
        handled.push(job);
        return Promise.resolve();
      },
      logger,
      idleDelayMs: 5,
      errorDelayMs: 10,
      maxErrorDelayMs: 1_000,
    });
    void worker.run();
    await vi.waitFor(() => expect(handled).toEqual(['job']));
    await worker.stop();
    // Waits of 10, 20 and 40 ms after the three failures.
    expect(times[3]! - times[0]!).toBeGreaterThanOrEqual(65);
  });

  it('keeps going when handling a job fails', async () => {
    const queue = ['bad', 'good'];
    const handled: string[] = [];
    const worker = createWorker({
      slots: 1,
      claim: () => Promise.resolve(queue.shift() ?? null),
      handle: (job) => {
        if (job === 'bad') return Promise.reject(new Error('boom'));
        handled.push(job);
        return Promise.resolve();
      },
      logger,
      ...fast,
    });
    void worker.run();
    await vi.waitFor(() => expect(handled).toEqual(['good']));
    await worker.stop();
  });

  it('stops claiming at once but waits for running jobs', async () => {
    const release = deferred();
    const started = deferred();
    let claims = 0;
    let finished = false;
    const worker = createWorker({
      slots: 1,
      claim: () => Promise.resolve(++claims === 1 ? 'job' : null),
      handle: async () => {
        started.resolve();
        await release.promise;
        finished = true;
      },
      logger,
      idleDelayMs: 60_000,
    });
    const run = worker.run();
    await started.promise;
    const stopped = worker.stop();
    let stopDone = false;
    void stopped.then(() => (stopDone = true));
    await new Promise((r) => setTimeout(r, 20));
    expect(stopDone).toBe(false);
    release.resolve();
    await stopped;
    await run;
    expect(finished).toBe(true);
    expect(claims).toBe(1);
  });

  it('wakes from a long idle wait when stopped', async () => {
    const worker = createWorker({
      slots: 2,
      claim: () => Promise.resolve(null),
      handle: () => Promise.resolve(),
      logger,
      idleDelayMs: 60_000,
    });
    void worker.run();
    await new Promise((r) => setTimeout(r, 10));
    const before = performance.now();
    await worker.stop();
    expect(performance.now() - before).toBeLessThan(1_000);
  });
});

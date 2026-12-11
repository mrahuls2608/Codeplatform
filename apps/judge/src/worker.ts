import type { Logger } from './logger.js';

export type Worker = {
  /** Resolves once stop() was called and every running job has finished. */
  run(): Promise<void>;
  /** Stops claiming new jobs and waits for running ones. */
  stop(): Promise<void>;
};

type Options<Job> = {
  slots: number;
  claim: () => Promise<Job | null>;
  /** Gets the slot number too, so each slot can use its own sandbox boxes. */
  handle: (job: Job, slot: number) => Promise<void>;
  logger: Logger;
  /** Wait after an empty queue before asking again. */
  idleDelayMs?: number;
  /** First wait after an error; it doubles up to maxErrorDelayMs. */
  errorDelayMs?: number;
  maxErrorDelayMs?: number;
};

/**
 * Runs one loop per slot. Each loop claims a job, handles it, and claims the
 * next, so the judge never holds more jobs than it has slots. When the API is
 * unreachable it backs off instead of hammering it.
 */
export function createWorker<Job>({
  slots,
  claim,
  handle,
  logger,
  idleDelayMs = 1_000,
  errorDelayMs = 1_000,
  maxErrorDelayMs = 30_000,
}: Options<Job>): Worker {
  const stopping = new AbortController();
  let running: Promise<void> | undefined;

  async function slotLoop(slot: number): Promise<void> {
    const log = logger.child({ slot });
    let failures = 0;
    while (!stopping.signal.aborted) {
      let job: Job | null;
      try {
        job = await claim();
      } catch (error) {
        failures += 1;
        const delay = Math.min(errorDelayMs * 2 ** (failures - 1), maxErrorDelayMs);
        log.warn({ err: error, retryInMs: delay }, 'Could not claim a job');
        await pause(delay, stopping.signal);
        continue;
      }
      failures = 0;
      if (job === null) {
        await pause(idleDelayMs, stopping.signal);
        continue;
      }
      try {
        await handle(job, slot);
      } catch (error) {
        log.error({ err: error }, 'Handling a job failed');
      }
    }
  }

  return {
    run() {
      running ??= Promise.all(Array.from({ length: slots }, (_, i) => slotLoop(i + 1))).then(
        () => undefined,
      );
      return running;
    },
    async stop() {
      stopping.abort();
      await running;
    },
  };
}

/** Waits for ms, or less if the signal aborts first. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}

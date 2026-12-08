import { describe, expect, test, vi } from 'vitest';
import { runWithLock, scheduledTasks, type ScheduledTask } from '../../src/tasks.js';
import { silentLogger, useTestDatabase } from '../support/test-app.js';

describe('scheduled tasks', () => {
  const database = useTestDatabase();

  test('a task runs when no other process holds its lock', async () => {
    const run = vi.fn<ScheduledTask['run']>().mockResolvedValue(undefined);
    const ran = await runWithLock(
      { name: 'lock-free', everyMs: 1000, run },
      database,
      silentLogger,
    );
    expect(ran).toBe(true);
    expect(run).toHaveBeenCalledOnce();
  });

  test('a second copy is skipped while the first still runs', async () => {
    let release!: () => void;
    const blocker = new Promise<void>((resolve) => (release = resolve));
    const slow: ScheduledTask = { name: 'overlap', everyMs: 1000, run: () => blocker };
    const second = vi.fn<ScheduledTask['run']>();

    const first = runWithLock(slow, database, silentLogger);
    await vi.waitFor(async () => {
      const { rows } = await database.pool.query(
        "SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND granted",
      );
      expect(rows.length).toBeGreaterThan(0);
    });

    expect(await runWithLock({ ...slow, run: second }, database, silentLogger)).toBe(false);
    expect(second).not.toHaveBeenCalled();

    release();
    expect(await first).toBe(true);
  });

  test('the lock is released when a task fails', async () => {
    const failing: ScheduledTask = {
      name: 'fails',
      everyMs: 1000,
      run: () => Promise.reject(new Error('boom')),
    };
    await expect(runWithLock(failing, database, silentLogger)).rejects.toThrow('boom');
    const ok = vi.fn<ScheduledTask['run']>().mockResolvedValue(undefined);
    expect(await runWithLock({ ...failing, run: ok }, database, silentLogger)).toBe(true);
  });

  test('every built-in task runs against the real schema', async () => {
    for (const task of scheduledTasks) {
      expect(await runWithLock(task, database, silentLogger)).toBe(true);
    }
  });
});

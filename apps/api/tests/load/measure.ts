/** Small helpers for load tests: run calls with a set concurrency and summarise times. */

export type Sample = { ms: number; status: number };

export async function pool<T>(items: T[], concurrency: number, run: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (next < items.length) await run(items[next++]!);
    }),
  );
}

export async function timed(call: () => Promise<Response>): Promise<Sample> {
  const start = performance.now();
  const res = await call();
  await res.arrayBuffer();
  return { ms: performance.now() - start, status: res.status };
}

export function summary(samples: Sample[]) {
  const ms = samples.map((s) => s.ms).sort((a, b) => a - b);
  const at = (p: number) => ms[Math.min(ms.length - 1, Math.ceil((p / 100) * ms.length) - 1)]!;
  return {
    count: ms.length,
    errors: samples.filter((s) => s.status >= 400).length,
    p50: Math.round(at(50)),
    p95: Math.round(at(95)),
    max: Math.round(ms.at(-1)!),
  };
}

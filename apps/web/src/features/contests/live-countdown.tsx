'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { formatLeft, spokenLeft } from './countdown';

/**
 * Counts down to `target` using the server's clock, not the browser's, then
 * refreshes the page so the questions or results appear (CON-8).
 */
export function LiveCountdown({
  target,
  serverTime,
  label,
}: {
  target: string;
  serverTime: string;
  label: string;
}) {
  const router = useRouter();
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const skew = Date.parse(serverTime) - Date.now();
    const tick = () => setNow(Date.now() + skew);
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [serverTime]);

  const left = Date.parse(target) - (now ?? Date.parse(serverTime));
  const done = now !== null && left <= 0;

  useEffect(() => {
    if (done) router.refresh();
  }, [done, router]);

  return (
    <div className="flex flex-col gap-1">
      <span className="text-small text-muted">{label}</span>
      <span aria-hidden className="font-mono text-title font-semibold tabular-nums">
        {formatLeft(left)}
      </span>
      <span className="sr-only">{spokenLeft(left)}</span>
    </div>
  );
}

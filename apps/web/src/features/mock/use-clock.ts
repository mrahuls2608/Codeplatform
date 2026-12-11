'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Seconds left until `deadlineAt`, by the server's clock. The difference
 * between the server's time and this device's is measured once, so a wrong
 * device clock doesn't change the countdown (AC-MOCK-3.1). `onTimeUp` runs
 * once, on the first tick at or after the deadline.
 */
export function useSecondsLeft(
  deadlineAt: string,
  serverTime: string,
  onTimeUp: () => void,
): number {
  const [offset] = useState(() => Date.parse(serverTime) - Date.now());
  const [seconds, setSeconds] = useState(() =>
    Math.ceil((Date.parse(deadlineAt) - (Date.now() + offset)) / 1000),
  );
  const timeUp = useRef(onTimeUp);
  useEffect(() => {
    timeUp.current = onTimeUp;
  }, [onTimeUp]);

  useEffect(() => {
    let fired = false;
    const tick = () => {
      const left = Math.ceil((Date.parse(deadlineAt) - (Date.now() + offset)) / 1000);
      setSeconds(left);
      if (left <= 0 && !fired) {
        fired = true;
        timeUp.current();
      }
    };
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [deadlineAt, offset]);

  return seconds;
}

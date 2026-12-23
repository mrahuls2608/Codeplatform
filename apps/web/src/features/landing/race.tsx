'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import s from './landing.module.css';

/** Made-up players and their points after each step of the replay. */
const players = [
  { name: 'meera', points: [100, 100, 200, 200, 300, 300] },
  { name: 'kabir_dev', points: [0, 100, 200, 300, 300, 300] },
  { name: 'zoya.codes', points: [100, 100, 100, 200, 200, 200] },
  { name: 'asha (you)', points: [0, 100, 100, 200, 300, 400], me: true },
  { name: 'arjun_k', points: [0, 0, 100, 100, 200, 200] },
  { name: 'li_wei', points: [100, 100, 100, 100, 100, 200] },
  { name: 'tanvi', points: [0, 0, 0, 100, 100, 100] },
] as const;

const steps = 6;
const rowHeight = 70;

function order(step: number): number[] {
  return players
    .map((p, i) => ({ i, score: p.points[step] ?? 0, me: 'me' in p }))
    .sort((a, b) => b.score - a.score || (a.me ? -1 : b.me ? 1 : a.i - b.i))
    .map((p) => p.i);
}

function clock(step: number): string {
  if (step >= steps) return 'Final';
  const minutes = 90 - step * 16;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00`;
}

/** A leaderboard replay where "you" climb to first place. Starts when scrolled into view. */
export function Race({ title }: { title: ReactNode }) {
  const [step, setStep] = useState(0);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let timer: number | undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting || timer !== undefined) return;
        if (reduced) {
          setStep(steps);
          timer = 0;
          return;
        }
        let current = 0;
        timer = window.setInterval(() => {
          current = (current + 1) % (steps + 3);
          setStep(Math.min(current, steps));
        }, 1300);
      },
      { threshold: 0.3 },
    );
    observer.observe(list);
    return () => {
      observer.disconnect();
      window.clearInterval(timer);
    };
  }, []);

  const shown = Math.min(step, steps - 1);
  const ranks = order(shown);

  return (
    <>
      <div className={s.raceh}>
        {title}
        <div className={s.clock} aria-hidden="true">
          {clock(step)}
        </div>
      </div>
      <p className="sr-only">
        A replay of a contest leaderboard in which you climb to first place.
      </p>
      <ol
        ref={listRef}
        className={s.bars}
        style={{ height: players.length * rowHeight }}
        aria-hidden="true"
      >
        {players.map((player, i) => {
          const rank = ranks.indexOf(i);
          const score = player.points[shown] ?? 0;
          return (
            <li
              key={player.name}
              className={s.bar}
              data-me={'me' in player ? '' : undefined}
              style={{ transform: `translateY(${rank * rowHeight}px)` }}
            >
              <span className={s.rk}>{rank + 1}</span>
              <div className={s.fill}>
                <i style={{ width: `${Math.max(18, score / 4)}%` }}>{player.name}</i>
              </div>
              <span className={s.pt}>{score}</span>
            </li>
          );
        })}
      </ol>
    </>
  );
}

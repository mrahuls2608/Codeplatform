'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import s from './landing.module.css';

const screens = ['Daily streak', 'Live contest', 'Invites'] as const;
const streakDays = 21;

type Row = readonly [name: string, points: number];
const climb: readonly (readonly Row[])[] = [
  [
    ['meera', 300],
    ['kabir_dev', 300],
    ['asha (you)', 200],
  ],
  [
    ['meera', 300],
    ['asha (you)', 300],
    ['kabir_dev', 300],
  ],
  [
    ['asha (you)', 400],
    ['meera', 300],
    ['kabir_dev', 300],
  ],
];

/** A phone that turns as you scroll and walks through three screens on its own. */
export function PhoneDemo({ heading }: { heading: ReactNode }) {
  const [screen, setScreen] = useState(0);
  const [started, setStarted] = useState(false);
  const [streak, setStreak] = useState(0);
  const [climbStep, setClimbStep] = useState(0);
  const [rating, setRating] = useState(1604);
  const phoneRef = useRef<HTMLDivElement>(null);

  // Start once the phone is on screen.
  useEffect(() => {
    const phone = phoneRef.current;
    if (!phone) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setStarted(true);
          observer.disconnect();
        }
      },
      { threshold: 0.3 },
    );
    observer.observe(phone);
    return () => observer.disconnect();
  }, []);

  // Each screen's own animation, then on to the next one.
  useEffect(() => {
    if (!started) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timers: number[] = [];
    const at = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, reduced ? 0 : ms));

    if (screen === 0) {
      at(0, () => setStreak(0));
      for (let day = 1; day <= streakDays; day++) at(day * 55, () => setStreak(day));
    }
    if (screen === 1) {
      at(0, () => {
        setClimbStep(0);
        setRating(1604);
      });
      at(900, () => setClimbStep(1));
      at(1800, () => setClimbStep(2));
      for (let v = 1605; v <= 1642; v++) at(1800 + (v - 1604) * 16, () => setRating(v));
    }
    if (!reduced) at(4600, () => setScreen((n) => (n + 1) % screens.length));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [screen, started]);

  // Turn the phone as it scrolls past.
  useEffect(() => {
    const phone = phoneRef.current;
    if (!phone || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const box = phone.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, (innerHeight - box.top) / (innerHeight + box.height)));
      phone.style.setProperty('--ry', `${(-30 + 60 * p).toFixed(1)}deg`);
      phone.style.setProperty('--rx', `${(10 - 14 * p).toFixed(1)}deg`);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    addEventListener('scroll', onScroll, { passive: true });
    return () => {
      removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);

  const rows = climb[climbStep] ?? climb[0]!;

  return (
    <div className={`${s.in} ${s.phw}`}>
      <div>
        {heading}
        <div className={s.pl}>
          {screens.map((name, i) => (
            <button
              key={name}
              type="button"
              className={s.pb}
              aria-pressed={screen === i}
              onClick={() => {
                setStarted(true);
                setScreen(i);
              }}
            >
              <span aria-hidden="true">0{i + 1}</span>
              <b>{name}</b>
            </button>
          ))}
        </div>
      </div>
      <div className={s.stage} aria-hidden="true">
        <div className={s.phone} ref={phoneRef}>
          <div className={s.sc}>
            <div className={s.notch} />
            <div className={s.tr} style={{ transform: `translateX(-${screen * 100}%)` }}>
              <div className={s.s}>
                <span className={s.m}>Good morning, Asha</span>
                <h3>Daily streak</h3>
                <div
                  className={s.ring2}
                  style={{ '--p': (streak / streakDays) * 100 } as React.CSSProperties}
                >
                  <div>
                    <span>
                      <b>{streak}</b>
                      <br />
                      <span className={s.m}>days</span>
                    </span>
                  </div>
                </div>
                <div className={`${s.cardm} ${s.today}`}>
                  <span>
                    <b>Today’s question</b>
                    <br />
                    <span className={s.m}>Two Sum · Easy</span>
                  </span>
                  <span className={s.solve}>Solve</span>
                </div>
              </div>
              <div className={s.s}>
                <span className={s.m}>Winter Cup · live</span>
                <h3>You’re climbing</h3>
                <div className={s.cardm}>
                  {rows.map(([name, points], i) => (
                    <div
                      key={name}
                      className={s.pr}
                      data-me={name.includes('you') ? '' : undefined}
                    >
                      <span>
                        {i + 1}. {name}
                      </span>
                      <span>{points}</span>
                    </div>
                  ))}
                </div>
                <div className={s.cardm}>
                  <span className={s.m}>Rating</span>
                  <div className={s.rating}>
                    {rating} {rating === 1642 && <span>+38 ★</span>}
                  </div>
                </div>
              </div>
              <div className={s.s} data-go={screen === 2 ? '' : undefined}>
                <span className={s.m}>Notifications</span>
                <h3>They want you</h3>
                <div className={s.nt}>
                  <div className={s.av} style={{ background: 'var(--accent)' }}>
                    AL
                  </div>
                  <div>
                    <b>Acme Labs invited you</b>
                    <small>Backend screen · 60 min</small>
                  </div>
                </div>
                <div className={s.nt}>
                  <div className={s.av} style={{ background: 'var(--accent-2)' }}>
                    BC
                  </div>
                  <div>
                    <b>Winter Cup in 1 hour</b>
                    <small>Byte Club · 3 questions</small>
                  </div>
                </div>
                <div className={s.nt}>
                  <div className={s.av} style={{ background: '#fff' }}>
                    ✓
                  </div>
                  <div>
                    <b>Mock report ready</b>
                    <small>22 / 22 · 17 min</small>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

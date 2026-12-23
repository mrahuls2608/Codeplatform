'use client';

import { useEffect } from 'react';

const glyphs = '!<>-_\\/[]{}=+*^?#01';
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

/**
 * The landing page's scroll and pointer effects. The page renders complete
 * without them; this only moves what is already there.
 */
export function LandingMotion() {
  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const one = <T extends Element>(name: string) =>
      document.querySelector<T & HTMLElement>(`[data-lp="${name}"]`);
    const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
    const cleanups: (() => void)[] = [];
    const listen = <K extends keyof WindowEventMap>(
      type: K,
      fn: (e: WindowEventMap[K]) => void,
      target: Window | HTMLElement = window,
    ) => {
      target.addEventListener(type, fn as EventListener, { passive: true });
      cleanups.push(() => target.removeEventListener(type, fn as EventListener));
    };

    // Headline: each line settles out of random code characters.
    if (!reduced) {
      all('[data-scramble]').forEach((el, line) => {
        const text = el.dataset.scramble ?? '';
        const start = performance.now() + line * 180;
        const id = window.setInterval(() => {
          const shown = ((performance.now() - start) / 700) * text.length;
          if (shown >= text.length) {
            el.textContent = text;
            window.clearInterval(id);
            return;
          }
          el.textContent = [...text]
            .map((c, i) =>
              i < shown || c === ' ' ? c : glyphs[Math.floor(Math.random() * glyphs.length)],
            )
            .join('');
        }, 30);
        cleanups.push(() => {
          window.clearInterval(id);
          el.textContent = text;
        });
      });
    }

    // Cursor ring and magnetic buttons, only with a mouse.
    const cur = one<HTMLDivElement>('cur');
    const ring = one<HTMLDivElement>('ring');
    if (fine && !reduced && cur && ring) {
      let mx = innerWidth / 2;
      let my = innerHeight / 2;
      let rx = mx;
      let ry = my;
      let frame = 0;
      listen('pointermove', (e) => {
        mx = e.clientX;
        my = e.clientY;
        cur.style.transform = `translate(${mx}px,${my}px)`;
      });
      const follow = () => {
        rx += (mx - rx) * 0.16;
        ry += (my - ry) * 0.16;
        ring.style.transform = `translate(${rx}px,${ry}px)`;
        frame = requestAnimationFrame(follow);
      };
      frame = requestAnimationFrame(follow);
      cleanups.push(() => cancelAnimationFrame(frame));
      const over = (e: Event) => {
        const hit = (e.target as Element | null)?.closest('a, button, [data-lp="tilt"]');
        if (hit) ring.dataset.big = '';
        else delete ring.dataset.big;
      };
      document.addEventListener('pointerover', over);
      cleanups.push(() => document.removeEventListener('pointerover', over));

      all('[data-mag]').forEach((el) => {
        const move = (e: PointerEvent) => {
          const r = el.getBoundingClientRect();
          el.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * 0.3}px,${(e.clientY - r.top - r.height / 2) * 0.4}px)`;
        };
        const leave = () => (el.style.transform = '');
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerleave', leave);
        cleanups.push(() => {
          el.removeEventListener('pointermove', move);
          el.removeEventListener('pointerleave', leave);
        });
      });

      // Photo cards tilt towards the pointer, with a moving glare.
      all('[data-lp="tilt"]').forEach((card) => {
        const move = (e: PointerEvent) => {
          const r = card.getBoundingClientRect();
          const x = (e.clientX - r.left) / r.width;
          const y = (e.clientY - r.top) / r.height;
          card.style.transform = `rotateY(${(x - 0.5) * 18}deg) rotateX(${(0.5 - y) * 18}deg) scale(1.02)`;
          card.style.setProperty('--x', `${x * 100}%`);
          card.style.setProperty('--y', `${y * 100}%`);
        };
        const leave = () => (card.style.transform = '');
        card.addEventListener('pointermove', move);
        card.addEventListener('pointerleave', leave);
        cleanups.push(() => {
          card.removeEventListener('pointermove', move);
          card.removeEventListener('pointerleave', leave);
        });
      });
    }

    // Everything tied to scrolling, in one frame-throttled handler.
    const nav = one<HTMLElement>('nav');
    const rows = all('[data-marquee]');
    const reveal = one<HTMLParagraphElement>('reveal');
    const words = reveal ? [...reveal.querySelectorAll<HTMLElement>('span > span')] : [];
    const hz = one<HTMLElement>('hz');
    const track = one<HTMLOListElement>('track');
    const bar = one<HTMLElement>('hzp');
    const panels = all('[data-lp="pan"]');
    const endTitle = one<HTMLHeadingElement>('endh');

    let ticking = 0;
    const update = () => {
      ticking = 0;
      const y = scrollY;
      const h = innerHeight;
      if (nav) {
        if (y > 30) nav.dataset.solid = '';
        else delete nav.dataset.solid;
      }
      if (!reduced) {
        rows.forEach((row) => {
          const dir = Number(row.dataset.marquee);
          row.style.transform = `translateX(${dir > 0 ? -y * 0.35 : y * 0.35 - 600}px)`;
        });
      }
      if (reveal) {
        const r = reveal.getBoundingClientRect();
        const lit = reduced
          ? words.length
          : Math.round(clamp((h * 0.8 - r.top) / (r.height + h * 0.3)) * words.length);
        words.forEach((w, i) => {
          if (i < lit) w.dataset.on = '';
          else delete w.dataset.on;
        });
      }
      if (hz && track) {
        const r = hz.getBoundingClientRect();
        const p = clamp(-r.top / (r.height - h));
        const max = track.scrollWidth - innerWidth + 48;
        track.style.transform = `translateX(${-p * Math.max(0, max)}px)`;
        if (bar) bar.style.width = `${p * 100}%`;
        panels.forEach((pan) => {
          const b = pan.getBoundingClientRect();
          if (b.left < innerWidth * 0.7 && b.right > innerWidth * 0.2) pan.dataset.live = '';
        });
      }
      if (endTitle && !reduced) {
        const r = endTitle.getBoundingClientRect();
        endTitle.style.setProperty(
          '--s',
          (0.62 + 0.38 * clamp((h - r.top) / (h * 0.9))).toFixed(3),
        );
      }
    };
    const onScroll = () => {
      if (!ticking) ticking = requestAnimationFrame(update);
    };
    listen('scroll', onScroll);
    listen('resize', onScroll);
    update();
    cleanups.push(() => cancelAnimationFrame(ticking));

    return () => cleanups.forEach((fn) => fn());
  }, []);

  return null;
}

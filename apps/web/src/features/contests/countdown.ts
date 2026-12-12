/** "2d 03:04:05", "03:04:05" or "04:05": the time left, never negative. */
export function formatLeft(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(total / 86_400);
  const h = Math.floor((total % 86_400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  const clock = h > 0 || d > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  return d > 0 ? `${d}d ${clock}` : clock;
}

/** Spoken form for screen readers, rounded to the minute so it isn't read every second. */
export function spokenLeft(ms: number): string {
  const minutes = Math.max(0, Math.ceil(ms / 60_000));
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  const parts = [
    d && `${d} ${d === 1 ? 'day' : 'days'}`,
    h && `${h} ${h === 1 ? 'hour' : 'hours'}`,
    (m || (!d && !h)) && `${m} ${m === 1 ? 'minute' : 'minutes'}`,
  ].filter(Boolean);
  return parts.join(' ');
}

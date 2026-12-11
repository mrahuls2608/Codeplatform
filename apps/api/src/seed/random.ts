/** A small seeded random generator, so the starter tests are the same on every run. */
export function random(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1));
  return {
    int,
    ints: (n: number, lo: number, hi: number) => Array.from({ length: n }, () => int(lo, hi)),
    word: (n: number, letters = 'abcdefghijklmnopqrstuvwxyz') =>
      Array.from({ length: n }, () => letters[int(0, letters.length - 1)]).join(''),
    pick: <T>(items: readonly T[]) => items[int(0, items.length - 1)]!,
    chance: (p: number) => next() < p,
  };
}

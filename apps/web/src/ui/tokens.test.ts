import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

/**
 * Checks the contrast pairs in docs/design-system.md, section 2, straight from
 * tokens.css: text needs 4.5:1, input borders and focus need 3:1.
 */

const css = readFileSync(path.join(import.meta.dirname, 'tokens.css'), 'utf8');

/** The declarations inside the block that opens with `opening` (last match if `last`). */
function block(opening: string, { last = false } = {}): string {
  const start = last ? css.lastIndexOf(`${opening} {`) : css.indexOf(`${opening} {`);
  if (start === -1) throw new Error(`No "${opening}" block in tokens.css`);
  return css.slice(start, css.indexOf('}', start));
}

type Palette = Record<string, string>;

function parse(source: string): Palette {
  const palette: Palette = {};
  for (const [, name, value] of source.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/gi)) {
    if (name && value) palette[name] = value.toLowerCase();
  }
  return palette;
}

const light = parse(block(":root,\n[data-theme='light']"));
const normal = parse(block("[data-theme='normal'],\n[data-style='code']"));
const deviceDark = parse(block(':root:not([data-theme])'));
const relax = parse(block("[data-theme='relax'],\n[data-theme='relax'] [data-style='code']"));
const focus = parse(block("[data-theme='focus'],\n[data-theme='focus'] [data-style='code']"));
// Code style gets every value of its mode, then that mode's deeper surfaces.
const codeNormal: Palette = { ...normal, ...parse(block("[data-style='code']", { last: true })) };
const codeRelax: Palette = {
  ...relax,
  ...parse(block("[data-theme='relax'] [data-style='code']", { last: true })),
};
const codeFocus: Palette = {
  ...focus,
  ...parse(block("[data-theme='focus'] [data-style='code']", { last: true })),
};

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

function expectContrast(palette: Palette, fg: string, bg: string, minimum: number) {
  const a = palette[fg];
  const b = palette[bg];
  expect(a, `token ${fg}`).toBeDefined();
  expect(b, `token ${bg}`).toBeDefined();
  const ratio = contrast(a!, b!);
  expect(ratio, `${fg} on ${bg}: ${ratio.toFixed(2)}:1, needs ${minimum}:1`).toBeGreaterThanOrEqual(
    minimum,
  );
}

const surfaces = ['bg', 'surface', 'sunken'];
const statuses = ['success', 'warning', 'danger', 'info'];

const modes: [string, Palette][] = [
  ['Light', light],
  ['Normal', normal],
  ['Relax', relax],
  ['Focus', focus],
];

const cases: [string, Palette][] = [
  ...modes,
  ['Code in Normal', codeNormal],
  ['Code in Relax', codeRelax],
  ['Code in Focus', codeFocus],
];

describe.each(cases)('%s contrast', (_name, palette) => {
  test.each(surfaces)('text, muted and accent on %s reach 4.5:1', (surface) => {
    for (const fg of ['text', 'muted', 'accent']) expectContrast(palette, fg, surface, 4.5);
  });

  test.each(surfaces)('control borders on %s reach 3:1', (surface) => {
    expectContrast(palette, 'control', surface, 3);
  });

  test('on-accent on accent reaches 4.5:1', () => {
    expectContrast(palette, 'on-accent', 'accent', 4.5);
  });

  test('danger button text (surface on danger) reaches 4.5:1', () => {
    expectContrast(palette, 'surface', 'danger', 4.5);
  });

  test.each(statuses)('%s text on its background reaches 4.5:1', (status) => {
    expectContrast(palette, status, `${status}-bg`, 4.5);
  });

  test('the decorative accents are large-type readable (3:1) on bg', () => {
    expectContrast(palette, 'accent-2', 'bg', 3);
    expectContrast(palette, 'accent-3', 'bg', 3);
  });
});

describe.each(modes)('%s Arena band contrast', (_name, palette) => {
  test.each([
    ['on-band', 'band'],
    ['on-band-muted', 'band'],
    ['spark', 'band'],
    ['on-spark', 'spark'],
  ])('%s with %s reaches 4.5:1', (fg, bg) => {
    expectContrast(palette, fg, bg, 4.5);
  });
});

describe('token blocks', () => {
  test.each(modes)('%s defines the same tokens as Light', (_name, palette) => {
    expect(Object.keys(palette).sort()).toEqual(Object.keys(light).sort());
  });

  test('the device-dark copy matches the chosen Normal copy exactly', () => {
    expect(deviceDark).toEqual(normal);
  });
});

describe('Code style', () => {
  test('uses deeper surfaces than the page in every dark mode', () => {
    for (const [code, page] of [
      [codeNormal, normal],
      [codeRelax, relax],
      [codeFocus, focus],
    ] as const) {
      expect(luminance(code.bg!)).toBeLessThan(luminance(page.bg!));
    }
  });

  test('is dark by default, so it stays dark in Light', () => {
    expect(block("[data-theme='normal'],\n[data-style='code']")).toContain('color-scheme: dark');
    expect(codeNormal.success).toBe(normal.success);
  });
});

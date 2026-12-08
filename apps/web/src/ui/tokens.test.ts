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
const dark = parse(block("[data-theme='dark'],\n[data-style='code']"));
const deviceDark = parse(block(":root:not([data-theme='light'])"));
// Code style gets every dark value, then its own deeper surfaces.
const code: Palette = { ...dark, ...parse(block("[data-style='code']", { last: true })) };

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

const cases: [string, Palette][] = [
  ['Site light', light],
  ['Site dark', dark],
  ['Code', code],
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
});

describe('Arena band contrast', () => {
  test.each([
    ['on-band', 'band'],
    ['on-band-muted', 'band'],
    ['spark', 'band'],
    ['on-spark', 'spark'],
  ])('%s with %s reaches 4.5:1', (fg, bg) => {
    expectContrast(light, fg, bg, 4.5);
  });
});

describe('token blocks', () => {
  test('light and dark define the same color tokens', () => {
    const colorsOnly = (p: Palette) =>
      Object.keys(p).filter((k) => !k.includes('band') && !k.includes('spark'));
    expect(Object.keys(dark).sort()).toEqual(colorsOnly(light).sort());
  });

  test('the device-dark copy matches the chosen-dark copy exactly', () => {
    expect(deviceDark).toEqual(dark);
  });
});

describe('Code style', () => {
  test('uses its own deeper surfaces from the design system', () => {
    expect(code).toMatchObject({ bg: '#0e1318', surface: '#151c23', sunken: '#1e2730' });
  });

  test('shares the dark block, so status colors are dark too', () => {
    expect(block("[data-theme='dark'],\n[data-style='code']")).toContain('color-scheme: dark');
    expect(code.success).toBe(dark.success);
  });
});

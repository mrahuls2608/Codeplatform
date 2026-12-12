import { describe, expect, test } from 'vitest';
import { money, toPaise } from './labels';

describe('money', () => {
  test('reads rupees into paise without float drift', () => {
    expect(toPaise('499')).toBe(49_900);
    expect(toPaise('0.29')).toBe(29);
    expect(toPaise(' 10.5 ')).toBe(1_050);
    expect(toPaise('-1')).toBeNull();
    expect(toPaise('1.234')).toBeNull();
    expect(toPaise('abc')).toBeNull();
  });

  test('shows paise as rupees', () => {
    expect(money(49_900)).toBe('₹499.00');
  });
});

import { describe, expect, test } from 'vitest';
import { mergeMessages, type ChatMessage } from './messages';

const m = (id: string, at: string): ChatMessage => ({
  id,
  author: 'asha',
  body: id,
  announcement: false,
  createdAt: `2026-12-01T10:00:${at}.000Z`,
});

describe('mergeMessages', () => {
  test('keeps one copy of each message, oldest first', () => {
    const merged = mergeMessages([m('b', '02'), m('c', '03')], [m('a', '01'), m('c', '03')]);
    expect(merged.map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });

  test('breaks ties in time by id', () => {
    expect(mergeMessages([m('y', '01')], [m('x', '01')]).map((x) => x.id)).toEqual(['x', 'y']);
  });
});

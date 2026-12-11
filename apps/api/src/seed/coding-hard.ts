import { random } from './random.js';
import type { CodingSeed } from './types.js';

const r = random(303);

/** Six hard coding questions of the starter set (task 3.9). */
export const hardCoding: CodingSeed[] = [
  {
    title: 'Edit distance',
    difficulty: 'HARD',
    topics: ['dynamic-programming', 'strings'],
    statement: `In one step you can insert a character, delete a character or replace a character. Return the fewest steps that turn \`a\` into \`b\`.

**Constraints**
- 0 ≤ length of \`a\`, \`b\` ≤ 800
- Both contain lowercase English letters only`,
    signature: {
      name: 'editDistance',
      params: [
        { name: 'a', type: 'string' },
        { name: 'b', type: 'string' },
      ],
      returns: 'int',
    },
    timeLimitMs: 3000,
    hints: [
      'Think about the last characters of both prefixes.',
      'dp[i][j] is the answer for the first i letters of a and the first j letters of b.',
    ],
    solution:
      '`dp[i][j] = dp[i−1][j−1]` when the letters match, else `1 + min(dp[i−1][j], dp[i][j−1], dp[i−1][j−1])`. Two rows are enough. O(|a| × |b|).',
    python: `def edit_distance(a, b):
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            if ca == cb:
                cur.append(prev[j - 1])
            else:
                cur.append(1 + min(prev[j], cur[j - 1], prev[j - 1]))
        prev = cur
    return prev[-1]
`,
    solve: (a: string, b: string) => {
      let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
      for (let i = 1; i <= a.length; i++) {
        const cur = [i];
        for (let j = 1; j <= b.length; j++)
          cur.push(
            a[i - 1] === b[j - 1]
              ? prev[j - 1]!
              : 1 + Math.min(prev[j]!, cur[j - 1]!, prev[j - 1]!),
          );
        prev = cur;
      }
      return prev[b.length]!;
    },
    samples: [
      ['horse', 'ros'],
      ['intention', 'execution'],
    ],
    hidden: [
      ['', ''],
      ['', 'abc'],
      ['abc', ''],
      ['same', 'same'],
      [r.word(800, 'ab'), r.word(800, 'ab')],
      [r.word(600), r.word(800)],
    ],
  },
  {
    title: 'Trapping rain water',
    difficulty: 'HARD',
    topics: ['arrays', 'two-pointers', 'stack'],
    statement: `\`heights\` describes a row of walls, each one unit wide. After heavy rain, how many units of water stay trapped between them?

**Constraints**
- 1 ≤ length of \`heights\` ≤ 10⁵
- 0 ≤ \`heights[i]\` ≤ 10⁴`,
    signature: { name: 'trap', params: [{ name: 'heights', type: 'int[]' }], returns: 'int' },
    hints: [
      'Water above a position is min(tallest wall to the left, tallest to the right) − its own height.',
      'Two pointers can find both maximums without extra lists.',
    ],
    solution:
      'Move two pointers inwards from both ends, always moving the side with the lower wall and adding `max on that side − height`. O(n) time, O(1) space.',
    python: `def trap(heights):
    lo, hi = 0, len(heights) - 1
    left_max = right_max = water = 0
    while lo < hi:
        if heights[lo] < heights[hi]:
            left_max = max(left_max, heights[lo])
            water += left_max - heights[lo]
            lo += 1
        else:
            right_max = max(right_max, heights[hi])
            water += right_max - heights[hi]
            hi -= 1
    return water
`,
    solve: (h: number[]) => {
      const left: number[] = [];
      let m = 0;
      for (const x of h) left.push((m = Math.max(m, x)));
      let water = 0;
      m = 0;
      for (let i = h.length - 1; i >= 0; i--) {
        m = Math.max(m, h[i]!);
        water += Math.min(m, left[i]!) - h[i]!;
      }
      return water;
    },
    samples: [[[0, 1, 0, 2, 1, 0, 1, 3, 2, 1, 2, 1]], [[4, 2, 0, 3, 2, 5]]],
    hidden: [
      [[5]],
      [[1, 2, 3, 4, 5]],
      [[5, 0, 5]],
      [[10000, ...Array<number>(99998).fill(0), 10000]],
      [r.ints(100000, 0, 10000)],
    ],
  },
  {
    title: 'Longest increasing subsequence',
    difficulty: 'HARD',
    topics: ['dynamic-programming', 'binary-search'],
    statement: `Return the length of the longest subsequence of \`nums\` whose values strictly increase. A subsequence keeps the original order but may skip items.

O(n²) is too slow for the largest tests; aim for O(n log n).

**Constraints**
- 1 ≤ length of \`nums\` ≤ 10⁵
- −10⁹ ≤ \`nums[i]\` ≤ 10⁹`,
    signature: { name: 'lis', params: [{ name: 'nums', type: 'int[]' }], returns: 'int' },
    hints: [
      'Keep, for each length, the smallest possible last value of an increasing subsequence of that length.',
      'That list stays sorted, so you can binary search it.',
    ],
    solution:
      'Patience sorting: for each x, find the first tail ≥ x with binary search and replace it, or append x if none. The number of tails is the answer. O(n log n).',
    python: `from bisect import bisect_left


def lis(nums):
    tails = []
    for x in nums:
        i = bisect_left(tails, x)
        if i == len(tails):
            tails.append(x)
        else:
            tails[i] = x
    return len(tails)
`,
    solve: (nums: number[]) => {
      const tails: number[] = [];
      for (const x of nums) {
        let lo = 0;
        let hi = tails.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (tails[mid]! < x) lo = mid + 1;
          else hi = mid;
        }
        tails[lo] = x;
      }
      return tails.length;
    },
    samples: [[[10, 9, 2, 5, 3, 7, 101, 18]], [[7, 7, 7, 7]]],
    hidden: [
      [[1]],
      [Array.from({ length: 100000 }, (_, i) => i)],
      [Array.from({ length: 100000 }, (_, i) => -i)],
      [r.ints(100000, -1e9, 1e9)],
      [r.ints(100000, 0, 50)],
    ],
  },
  {
    title: 'Smallest window with all letters',
    difficulty: 'HARD',
    topics: ['strings', 'sliding-window', 'hash-map'],
    statement: `Return the shortest substring of \`s\` that contains every letter of \`t\`, counting repeats (if \`t\` has two \`a\`s, the window needs two). If several are equally short, return the one that starts first. If there is none, return an empty string.

**Constraints**
- 1 ≤ length of \`s\`, \`t\` ≤ 10⁵
- Both contain lowercase English letters only`,
    signature: {
      name: 'minWindow',
      params: [
        { name: 's', type: 'string' },
        { name: 't', type: 'string' },
      ],
      returns: 'string',
    },
    hints: [
      'Grow the window to the right until it has everything, then shrink it from the left.',
      'Count how many letters are still missing so each step is O(1).',
    ],
    solution:
      'Slide a window: extend the right end, and while the window covers t, record it if strictly shorter than the best and move the left end. Recording only strictly shorter windows keeps the first one. O(|s| + |t|).',
    python: `def min_window(s, t):
    need = {}
    for c in t:
        need[c] = need.get(c, 0) + 1
    missing = len(t)
    best = (len(s) + 1, 0)
    left = 0
    for right, c in enumerate(s):
        if need.get(c, 0) > 0:
            missing -= 1
        need[c] = need.get(c, 0) - 1
        while missing == 0:
            if right - left + 1 < best[0]:
                best = (right - left + 1, left)
            d = s[left]
            need[d] += 1
            if need[d] > 0:
                missing += 1
            left += 1
    return "" if best[0] > len(s) else s[best[1]:best[1] + best[0]]
`,
    solve: (s: string, t: string) => {
      const need = new Map<string, number>();
      for (const c of t) need.set(c, (need.get(c) ?? 0) + 1);
      let missing = t.length;
      let best: [number, number] = [s.length + 1, 0];
      let left = 0;
      for (let right = 0; right < s.length; right++) {
        const c = s[right]!;
        if ((need.get(c) ?? 0) > 0) missing--;
        need.set(c, (need.get(c) ?? 0) - 1);
        while (missing === 0) {
          if (right - left + 1 < best[0]) best = [right - left + 1, left];
          const d = s[left]!;
          need.set(d, need.get(d)! + 1);
          if (need.get(d)! > 0) missing++;
          left++;
        }
      }
      return best[0] > s.length ? '' : s.slice(best[1], best[1] + best[0]);
    },
    samples: [
      ['adobecodebanc', 'abc'],
      ['a', 'aa'],
    ],
    hidden: [
      ['a', 'a'],
      ['ab', 'b'],
      ['abab', 'ab'],
      ['aaflslflsldkalskaaa', 'aaa'],
      [r.word(100000), 'xyzzy'],
      [r.word(100000, 'abcde'), r.word(500, 'abcde')],
      [r.word(2000), 'abcdefghijklmnopqrstuvwxyz'.repeat(100)],
    ],
  },
  {
    title: 'Shortest path in a maze',
    difficulty: 'HARD',
    topics: ['graphs', 'bfs', 'matrix'],
    statement: `\`grid\` is a maze. Each row is a string where \`#\` is a wall, \`.\` is open floor, \`S\` is the start and \`E\` is the exit (there is exactly one of each). Each step moves up, down, left or right onto a cell that is not a wall.

Return the fewest steps from \`S\` to \`E\`, or \`-1\` if the exit can't be reached.

**Constraints**
- 1 ≤ rows, columns ≤ 300`,
    signature: {
      name: 'shortestPath',
      params: [{ name: 'grid', type: 'string[]' }],
      returns: 'int',
    },
    hints: [
      'Every step costs the same, so breadth-first search finds the shortest path.',
      'Mark cells as seen when you add them to the queue, not when you take them out.',
    ],
    solution:
      'Run a breadth-first search from S, storing the distance to each cell the first time it is reached. The distance at E is the answer. O(rows × columns).',
    python: `from collections import deque


def shortest_path(grid):
    rows, cols = len(grid), len(grid[0])
    for r in range(rows):
        for c in range(cols):
            if grid[r][c] == "S":
                start = (r, c)
    dist = {start: 0}
    queue = deque([start])
    while queue:
        y, x = queue.popleft()
        if grid[y][x] == "E":
            return dist[(y, x)]
        for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
            if 0 <= ny < rows and 0 <= nx < cols and grid[ny][nx] != "#" and (ny, nx) not in dist:
                dist[(ny, nx)] = dist[(y, x)] + 1
                queue.append((ny, nx))
    return -1
`,
    solve: (grid: string[]) => {
      const rows = grid.length;
      const cols = grid[0]!.length;
      const flat = grid.join('');
      const start = flat.indexOf('S');
      const dist = new Int32Array(rows * cols).fill(-1);
      dist[start] = 0;
      const queue = [start];
      // The array iterator sees items pushed while it runs.
      for (const at of queue) {
        if (flat[at] === 'E') return dist[at];
        const y = Math.floor(at / cols);
        const x = at % cols;
        for (const [ny, nx] of [
          [y + 1, x],
          [y - 1, x],
          [y, x + 1],
          [y, x - 1],
        ] as const) {
          if (ny < 0 || nx < 0 || ny >= rows || nx >= cols) continue;
          const next = ny * cols + nx;
          if (flat[next] === '#' || dist[next] !== -1) continue;
          dist[next] = dist[at]! + 1;
          queue.push(next);
        }
      }
      return -1;
    },
    samples: [[['S.#', '..#', '#.E']], [['S#E']]],
    hidden: [
      [['SE']],
      [['S', '.', 'E']],
      [['S.....', '####.#', '.....E']],
      [maze(300, 300, 0.25)],
      [maze(300, 300, 0.45)],
      [snake(299)],
    ],
  },
  {
    title: 'Largest rectangle in a histogram',
    difficulty: 'HARD',
    topics: ['stack', 'arrays'],
    statement: `\`heights\` describes bars of a histogram, each one unit wide and standing side by side. Return the area of the largest rectangle that fits inside the bars.

**Constraints**
- 1 ≤ length of \`heights\` ≤ 10⁵
- 0 ≤ \`heights[i]\` ≤ 10⁴`,
    signature: {
      name: 'largestRectangle',
      params: [{ name: 'heights', type: 'int[]' }],
      returns: 'int',
    },
    hints: [
      'For each bar, how far can a rectangle of its height reach to the left and to the right?',
      'A stack of bars with increasing heights answers that for every bar in one pass.',
    ],
    solution:
      'Keep a stack of positions with increasing heights. When a lower bar arrives, pop: the popped bar’s rectangle reaches from just after the new stack top to just before the current position. Add a 0-height bar at the end to empty the stack. O(n).',
    python: `def largest_rectangle(heights):
    stack = []
    best = 0
    for i, h in enumerate(heights + [0]):
        while stack and heights[stack[-1]] >= h:
            top = stack.pop()
            left = stack[-1] + 1 if stack else 0
            best = max(best, heights[top] * (i - left))
        stack.append(i)
    return best
`,
    solve: (h: number[]) => {
      const n = h.length;
      const left = Array<number>(n);
      const right = Array<number>(n);
      const stack: number[] = [];
      for (let i = 0; i < n; i++) {
        while (stack.length && h[stack.at(-1)!]! >= h[i]!) stack.pop();
        left[i] = stack.length ? stack.at(-1)! + 1 : 0;
        stack.push(i);
      }
      stack.length = 0;
      for (let i = n - 1; i >= 0; i--) {
        while (stack.length && h[stack.at(-1)!]! >= h[i]!) stack.pop();
        right[i] = stack.length ? stack.at(-1)! - 1 : n - 1;
        stack.push(i);
      }
      return h.reduce((best, x, i) => Math.max(best, x * (right[i]! - left[i]! + 1)), 0);
    },
    samples: [[[2, 1, 5, 6, 2, 3]], [[2, 4]]],
    hidden: [
      [[0]],
      [[7]],
      [Array<number>(100000).fill(10000)],
      [Array.from({ length: 100000 }, (_, i) => i % 10001)],
      [r.ints(100000, 0, 10000)],
    ],
  },
];

/** A random maze with S in the top-left corner and E in the bottom-right one. */
function maze(rows: number, cols: number, walls: number): string[] {
  const grid: string[][] = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => (r.chance(walls) ? '#' : '.')),
  );
  grid[0]![0] = 'S';
  grid[rows - 1]![cols - 1] = 'E';
  return grid.map((row) => row.join(''));
}

/** A long winding corridor: the path visits almost every open cell. */
function snake(size: number): string[] {
  const grid: string[][] = Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) => {
      if (y % 2 === 0) return '.';
      const gapAtRight = y % 4 === 1;
      return (gapAtRight ? x === size - 1 : x === 0) ? '.' : '#';
    }),
  );
  grid[0]![0] = 'S';
  grid[size - 1]![size - 1] = 'E';
  return grid.map((row) => row.join(''));
}

import { random } from './random.js';
import type { CodingSeed } from './types.js';

const r = random(202);

/** Twelve medium coding questions of the starter set (task 3.9). */
export const mediumCoding: CodingSeed[] = [
  {
    title: 'Longest substring without repeats',
    difficulty: 'MEDIUM',
    topics: ['strings', 'sliding-window', 'hash-map'],
    statement: `Return the length of the longest stretch of \`s\` in which no character appears twice.

**Constraints**
- 0 ≤ length of \`s\` ≤ 10⁵
- \`s\` contains lowercase English letters only`,
    signature: {
      name: 'longestUnique',
      params: [{ name: 's', type: 'string' }],
      returns: 'int',
    },
    hints: [
      'Keep a window that never contains a repeat.',
      'Remember where you last saw each letter, and jump the window start past it.',
    ],
    solution:
      'Slide a window over the string. Remember the last position of each letter; when the new letter was seen inside the window, move the start just past that position. The answer is the widest window. O(n).',
    python: `def longest_unique(s):
    last = {}
    start = best = 0
    for i, c in enumerate(s):
        if last.get(c, -1) >= start:
            start = last[c] + 1
        last[c] = i
        best = max(best, i - start + 1)
    return best
`,
    solve: (s: string) => {
      const last = new Map<string, number>();
      let start = 0;
      let best = 0;
      for (const [i, c] of [...s].entries()) {
        if ((last.get(c) ?? -1) >= start) start = last.get(c)! + 1;
        last.set(c, i);
        best = Math.max(best, i - start + 1);
      }
      return best;
    },
    samples: [['abcabcbb'], ['pwwkew']],
    hidden: [
      [''],
      ['bbbbb'],
      ['abcdefghijklmnopqrstuvwxyz'],
      ['abba'],
      [r.word(100000)],
      [r.word(5000, 'abc')],
    ],
  },
  {
    title: 'Maximum subarray sum',
    difficulty: 'MEDIUM',
    topics: ['arrays', 'dynamic-programming'],
    statement: `Return the largest sum of a non-empty run of consecutive numbers in \`nums\`.

**Constraints**
- 1 ≤ length of \`nums\` ≤ 10⁵
- −10⁴ ≤ \`nums[i]\` ≤ 10⁴`,
    signature: { name: 'maxSubarray', params: [{ name: 'nums', type: 'int[]' }], returns: 'int' },
    hints: [
      'The best run ending here either extends the best run ending one step earlier, or starts here.',
    ],
    solution:
      "Kadane's algorithm: `here = max(x, here + x)` and `best = max(best, here)`. O(n) time, O(1) space.",
    python: `def max_subarray(nums):
    here = best = nums[0]
    for x in nums[1:]:
        here = max(x, here + x)
        best = max(best, here)
    return best
`,
    solve: (nums: number[]) => {
      let here = nums[0]!;
      let best = here;
      for (const x of nums.slice(1)) {
        here = Math.max(x, here + x);
        best = Math.max(best, here);
      }
      return best;
    },
    samples: [[[-2, 1, -3, 4, -1, 2, 1, -5, 4]], [[-3, -1, -2]]],
    hidden: [
      [[5]],
      [[-10000]],
      [[10000, -1, 10000]],
      [r.ints(100000, -10000, 10000)],
      [r.ints(100000, -100, 99)],
    ],
  },
  {
    title: 'Product of the others',
    difficulty: 'MEDIUM',
    topics: ['arrays', 'prefix-sum'],
    statement: `Return a list where position \`i\` holds the product of every number in \`nums\` except \`nums[i]\`. Try not to use division.

**Constraints**
- 2 ≤ length of \`nums\` ≤ 10
- −8 ≤ \`nums[i]\` ≤ 8, so every answer fits in a 32-bit int`,
    signature: {
      name: 'productExceptSelf',
      params: [{ name: 'nums', type: 'int[]' }],
      returns: 'int[]',
    },
    hints: [
      'The answer is (product of everything to the left) × (product of everything to the right).',
    ],
    solution:
      'Fill the answer with prefix products from the left, then walk from the right multiplying in a running suffix product. O(n) time, no division, so zeros need no special case.',
    python: `def product_except_self(nums):
    n = len(nums)
    out = [1] * n
    left = 1
    for i in range(n):
        out[i] = left
        left *= nums[i]
    right = 1
    for i in range(n - 1, -1, -1):
        out[i] *= right
        right *= nums[i]
    return out
`,
    solve: (nums: number[]) =>
      nums.map((_, i) => nums.reduce((p, x, j) => (j === i ? p : p * x), 1) + 0),
    samples: [[[1, 2, 3, 4]], [[-1, 1, 0, -3, 3]]],
    hidden: [
      [[0, 0]],
      [[8, 8, 8, 8, 8, 8, 8, 8, 8, 8]],
      [[-8, 8, -8, 8, -8, 8, -8, 8, -8, 8]],
      [r.ints(10, -8, 8)],
      [r.ints(7, -3, 3)],
    ],
  },
  {
    title: 'Rotate a square grid',
    difficulty: 'MEDIUM',
    topics: ['matrix', 'arrays'],
    statement: `\`matrix\` is an n × n grid. Return it turned 90° clockwise.

**Constraints**
- 1 ≤ n ≤ 100
- −1000 ≤ each value ≤ 1000`,
    signature: {
      name: 'rotate',
      params: [{ name: 'matrix', type: 'int[][]' }],
      returns: 'int[][]',
    },
    hints: ['Row i of the answer is column i of the input, read from bottom to top.'],
    solution:
      'The new cell (i, j) comes from (n − 1 − j, i). In place, you can transpose and then reverse each row. O(n²).',
    python: `def rotate(matrix):
    n = len(matrix)
    return [[matrix[n - 1 - j][i] for j in range(n)] for i in range(n)]
`,
    solve: (m: number[][]) => m.map((_, i) => m.map((_, j) => m[m.length - 1 - j]![i]!)),
    samples: [
      [
        [
          [1, 2, 3],
          [4, 5, 6],
          [7, 8, 9],
        ],
      ],
      [[[5]]],
    ],
    hidden: [
      [
        [
          [1, 2],
          [3, 4],
        ],
      ],
      [Array.from({ length: 50 }, () => r.ints(50, -1000, 1000))],
      [Array.from({ length: 100 }, () => r.ints(100, -1000, 1000))],
    ],
  },
  {
    title: 'Count the islands',
    difficulty: 'MEDIUM',
    topics: ['graphs', 'bfs', 'matrix'],
    statement: `\`grid\` is a map: each row is a string of \`1\` (land) and \`0\` (water). Land cells that touch up, down, left or right belong to the same island. Return the number of islands.

**Constraints**
- 1 ≤ rows, columns ≤ 200`,
    signature: {
      name: 'countIslands',
      params: [{ name: 'grid', type: 'string[]' }],
      returns: 'int',
    },
    hints: [
      'When you find unvisited land, you found a new island.',
      'Visit all of its land at once with a breadth-first search. Deep recursion may run out of stack.',
    ],
    solution:
      'Scan every cell; on unvisited land, count an island and flood it with a queue so each cell is visited once. O(rows × columns).',
    python: `from collections import deque


def count_islands(grid):
    rows, cols = len(grid), len(grid[0])
    seen = [[False] * cols for _ in range(rows)]
    count = 0
    for r in range(rows):
        for c in range(cols):
            if grid[r][c] == "1" and not seen[r][c]:
                count += 1
                seen[r][c] = True
                queue = deque([(r, c)])
                while queue:
                    y, x = queue.popleft()
                    for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                        if 0 <= ny < rows and 0 <= nx < cols and grid[ny][nx] == "1" and not seen[ny][nx]:
                            seen[ny][nx] = True
                            queue.append((ny, nx))
    return count
`,
    solve: (grid: string[]) => {
      const rows = grid.length;
      const cols = grid[0]!.length;
      const seen = new Set<number>();
      let count = 0;
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
          if (grid[y]![x] !== '1' || seen.has(y * cols + x)) continue;
          count++;
          const stack = [[y, x]];
          seen.add(y * cols + x);
          while (stack.length) {
            const [cy, cx] = stack.pop()!;
            for (const [ny, nx] of [
              [cy! + 1, cx!],
              [cy! - 1, cx!],
              [cy!, cx! + 1],
              [cy!, cx! - 1],
            ] as const) {
              if (ny < 0 || nx < 0 || ny >= rows || nx >= cols) continue;
              if (grid[ny]![nx] !== '1' || seen.has(ny * cols + nx)) continue;
              seen.add(ny * cols + nx);
              stack.push([ny, nx]);
            }
          }
        }
      return count;
    },
    samples: [[['11000', '11000', '00100', '00011']], [['111', '010', '111']]],
    hidden: [
      [['0']],
      [['1']],
      [['10101', '01010', '10101']],
      [Array.from({ length: 200 }, () => '1'.repeat(200))],
      [Array.from({ length: 200 }, () => r.word(200, '0001'))],
      [Array.from({ length: 150 }, () => r.word(180, '01'))],
    ],
  },
  {
    title: 'Fewest coins',
    difficulty: 'MEDIUM',
    topics: ['dynamic-programming'],
    statement: `You have unlimited coins of each value in \`coins\`. Return the fewest coins that add up to exactly \`amount\`, or \`-1\` if it can't be done.

**Constraints**
- 1 ≤ length of \`coins\` ≤ 12
- 1 ≤ \`coins[i]\` ≤ 10⁴
- 0 ≤ \`amount\` ≤ 10⁴`,
    signature: {
      name: 'minCoins',
      params: [
        { name: 'coins', type: 'int[]' },
        { name: 'amount', type: 'int' },
      ],
      returns: 'int',
    },
    hints: [
      'Taking the biggest coin first does not always work: try coins 1, 3, 4 and amount 6.',
      'Work out the answer for every amount from 0 up.',
    ],
    solution:
      '`best[a] = 1 + min(best[a − c])` over coins c ≤ a, with `best[0] = 0`. O(amount × coins).',
    python: `def min_coins(coins, amount):
    inf = amount + 1
    best = [0] + [inf] * amount
    for a in range(1, amount + 1):
        for c in coins:
            if c <= a and best[a - c] + 1 < best[a]:
                best[a] = best[a - c] + 1
    return -1 if best[amount] == inf else best[amount]
`,
    solve: (coins: number[], amount: number) => {
      const best = [0, ...Array<number>(amount).fill(Infinity)];
      for (let a = 1; a <= amount; a++)
        for (const c of coins) if (c <= a) best[a] = Math.min(best[a]!, best[a - c]! + 1);
      return Number.isFinite(best[amount]) ? best[amount] : -1;
    },
    samples: [
      [[1, 2, 5], 11],
      [[2], 3],
    ],
    hidden: [
      [[1], 0],
      [[1, 3, 4], 6],
      [[7], 10000],
      [[186, 419, 83, 408], 6249],
      [r.ints(12, 1, 10000), 10000],
      [[3, 7, 405, 436], 8839],
    ],
  },
  {
    title: 'Longest common subsequence',
    difficulty: 'MEDIUM',
    topics: ['dynamic-programming', 'strings'],
    statement: `A subsequence keeps some characters of a string in their order, not necessarily next to each other. Return the length of the longest subsequence that \`a\` and \`b\` share.

**Constraints**
- 1 ≤ length of \`a\`, \`b\` ≤ 1000
- Both contain lowercase English letters only`,
    signature: {
      name: 'lcs',
      params: [
        { name: 'a', type: 'string' },
        { name: 'b', type: 'string' },
      ],
      returns: 'int',
    },
    timeLimitMs: 3000,
    hints: ['Compare the answer for prefixes: what happens when the last letters are equal?'],
    solution:
      'If a[i] == b[j], `dp[i+1][j+1] = dp[i][j] + 1`, else the larger of dropping one letter. Keep two rows. O(|a| × |b|).',
    python: `def lcs(a, b):
    prev = [0] * (len(b) + 1)
    for ca in a:
        cur = [0]
        for j, cb in enumerate(b):
            if ca == cb:
                cur.append(prev[j] + 1)
            else:
                cur.append(cur[j] if cur[j] > prev[j + 1] else prev[j + 1])
        prev = cur
    return prev[-1]
`,
    solve: (a: string, b: string) => {
      let prev = Array<number>(b.length + 1).fill(0);
      for (const ca of a) {
        const cur = [0];
        for (let j = 0; j < b.length; j++)
          cur.push(ca === b[j] ? prev[j]! + 1 : Math.max(cur[j]!, prev[j + 1]!));
        prev = cur;
      }
      return prev[b.length]!;
    },
    samples: [
      ['abcde', 'ace'],
      ['abc', 'def'],
    ],
    hidden: [
      ['a', 'a'],
      ['abc', 'abc'],
      ['ab', 'ba'],
      [r.word(1000, 'abcd'), r.word(1000, 'abcd')],
      [r.word(800), r.word(1000)],
    ],
  },
  {
    title: 'Merge overlapping intervals',
    difficulty: 'MEDIUM',
    topics: ['sorting', 'arrays'],
    statement: `Each item of \`intervals\` is \`[start, end]\` with start ≤ end. Merge every pair that overlaps or touches (\`[1, 3]\` and \`[3, 5]\` become \`[1, 5]\`) and return the result sorted by start.

**Constraints**
- 1 ≤ length of \`intervals\` ≤ 10⁴
- 0 ≤ start ≤ end ≤ 10⁶`,
    signature: {
      name: 'mergeIntervals',
      params: [{ name: 'intervals', type: 'int[][]' }],
      returns: 'int[][]',
    },
    hints: [
      'Sort by start first.',
      'Then each interval either extends the last merged one or starts a new one.',
    ],
    solution:
      'Sort by start. Walk through: if the interval starts at or before the end of the last merged one, extend that end; otherwise append it. O(n log n).',
    python: `def merge_intervals(intervals):
    out = []
    for s, e in sorted(intervals):
        if out and s <= out[-1][1]:
            out[-1][1] = max(out[-1][1], e)
        else:
            out.append([s, e])
    return out
`,
    solve: (intervals: number[][]) => {
      const out: number[][] = [];
      for (const [s, e] of [...intervals].sort((x, y) => x[0]! - y[0]! || x[1]! - y[1]!)) {
        const last = out.at(-1);
        if (last && s! <= last[1]!) last[1] = Math.max(last[1]!, e!);
        else out.push([s!, e!]);
      }
      return out;
    },
    samples: [
      [
        [
          [1, 3],
          [2, 6],
          [8, 10],
          [15, 18],
        ],
      ],
      [
        [
          [1, 4],
          [4, 5],
        ],
      ],
    ],
    hidden: [
      [[[5, 5]]],
      [
        [
          [6, 8],
          [1, 9],
          [2, 4],
        ],
      ],
      [intervalCase(10000, 1000000)],
      [intervalCase(5000, 20000)],
    ],
  },
  {
    title: 'K-th largest number',
    difficulty: 'MEDIUM',
    topics: ['sorting', 'heap'],
    statement: `Return the \`k\`-th largest number in \`nums\`, counting repeated values separately (in \`[3, 3, 1]\`, the 2nd largest is 3).

**Constraints**
- 1 ≤ k ≤ length of \`nums\` ≤ 10⁵
- −10⁹ ≤ \`nums[i]\` ≤ 10⁹`,
    signature: {
      name: 'kthLargest',
      params: [
        { name: 'nums', type: 'int[]' },
        { name: 'k', type: 'int' },
      ],
      returns: 'int',
    },
    hints: ['Sorting works in O(n log n).', 'A min-heap of size k does it in O(n log k).'],
    solution:
      'Keep a min-heap of the k largest values seen; its top is the answer. Sorting the list and taking position n − k is also accepted.',
    python: `import heapq


def kth_largest(nums, k):
    return heapq.nlargest(k, nums)[-1]
`,
    solve: (nums: number[], k: number) => [...nums].sort((a, b) => b - a)[k - 1],
    samples: [
      [[3, 2, 1, 5, 6, 4], 2],
      [[3, 3, 1], 2],
    ],
    hidden: [
      [[7], 1],
      [[-1, -2, -3], 3],
      [r.ints(100000, -1e9, 1e9), 1],
      [r.ints(100000, -1e9, 1e9), 50000],
      [r.ints(100000, 0, 10), 99999],
    ],
  },
  {
    title: 'Search insert position',
    difficulty: 'MEDIUM',
    topics: ['binary-search', 'arrays'],
    statement: `\`nums\` is sorted from smallest to largest and has no repeats. Return the position of \`target\`, or, if it is not there, the position where it would be inserted to keep the list sorted.

Aim for O(log n).

**Constraints**
- 0 ≤ length of \`nums\` ≤ 10⁵
- −10⁹ ≤ \`nums[i]\`, \`target\` ≤ 10⁹`,
    signature: {
      name: 'searchInsert',
      params: [
        { name: 'nums', type: 'int[]' },
        { name: 'target', type: 'int' },
      ],
      returns: 'int',
    },
    hints: ['Find the first position whose value is at least the target.'],
    solution:
      'Binary search for the first index with `nums[i] >= target`, keeping `lo = 0`, `hi = n`. O(log n).',
    python: `def search_insert(nums, target):
    lo, hi = 0, len(nums)
    while lo < hi:
        mid = (lo + hi) // 2
        if nums[mid] < target:
            lo = mid + 1
        else:
            hi = mid
    return lo
`,
    solve: (nums: number[], target: number) => {
      const i = nums.findIndex((x) => x >= target);
      return i === -1 ? nums.length : i;
    },
    samples: [
      [[1, 3, 5, 6], 5],
      [[1, 3, 5, 6], 2],
    ],
    hidden: [
      [[], 4],
      [[1, 3, 5, 6], 7],
      [[1, 3, 5, 6], 0],
      [distinctSorted(100000), 0],
      [distinctSorted(100000), 1000000000],
      [distinctSorted(100000), -1000000000],
    ],
  },
  {
    title: 'Spiral order',
    difficulty: 'MEDIUM',
    topics: ['matrix', 'arrays'],
    statement: `Return every value of the m × n grid \`matrix\` in spiral order: along the top row to the right, down the right column, back along the bottom row, up the left column, and so on inwards.

**Constraints**
- 1 ≤ m, n ≤ 100`,
    signature: {
      name: 'spiralOrder',
      params: [{ name: 'matrix', type: 'int[][]' }],
      returns: 'int[]',
    },
    hints: [
      'Keep four borders: top, bottom, left and right. Move each one inwards after you walk it.',
    ],
    solution:
      'Walk the top row, then the right column, then (if rows remain) the bottom row backwards, then (if columns remain) the left column upwards, shrinking the borders each time. O(m × n).',
    python: `def spiral_order(matrix):
    out = []
    top, bottom, left, right = 0, len(matrix) - 1, 0, len(matrix[0]) - 1
    while top <= bottom and left <= right:
        for c in range(left, right + 1):
            out.append(matrix[top][c])
        for r in range(top + 1, bottom + 1):
            out.append(matrix[r][right])
        if top < bottom:
            for c in range(right - 1, left - 1, -1):
                out.append(matrix[bottom][c])
        if left < right:
            for r in range(bottom - 1, top, -1):
                out.append(matrix[r][left])
        top, bottom, left, right = top + 1, bottom - 1, left + 1, right - 1
    return out
`,
    solve: (m: number[][]) => {
      const rows = m.length;
      const cols = m[0]!.length;
      const seen = new Set<number>();
      const out: number[] = [];
      const steps = [
        [0, 1],
        [1, 0],
        [0, -1],
        [-1, 0],
      ] as const;
      let [y, x, d] = [0, 0, 0];
      for (let n = 0; n < rows * cols; n++) {
        out.push(m[y]![x]!);
        seen.add(y * cols + x);
        const [dy, dx] = steps[d]!;
        const ny = y + dy;
        const nx = x + dx;
        if (ny < 0 || nx < 0 || ny >= rows || nx >= cols || seen.has(ny * cols + nx))
          d = (d + 1) % 4;
        y += steps[d]![0];
        x += steps[d]![1];
      }
      return out;
    },
    samples: [
      [
        [
          [1, 2, 3],
          [4, 5, 6],
          [7, 8, 9],
        ],
      ],
      [
        [
          [1, 2, 3, 4],
          [5, 6, 7, 8],
          [9, 10, 11, 12],
        ],
      ],
    ],
    hidden: [
      [[[1]]],
      [[[1, 2, 3]]],
      [[[1], [2], [3]]],
      [Array.from({ length: 100 }, () => r.ints(100, -1000, 1000))],
      [Array.from({ length: 37 }, () => r.ints(64, 0, 9))],
    ],
  },
  {
    title: 'Decode ways',
    difficulty: 'MEDIUM',
    topics: ['dynamic-programming', 'strings'],
    statement: `Letters are coded as numbers: \`A\` → \`1\`, \`B\` → \`2\`, …, \`Z\` → \`26\`. Given a string of digits \`s\`, return how many ways it can be decoded back into letters. Codes never start with \`0\`, so \`"06"\` cannot be read as \`F\`.

**Constraints**
- 1 ≤ length of \`s\` ≤ 40 (the answer fits in a 32-bit int)
- \`s\` contains digits only`,
    signature: { name: 'numDecodings', params: [{ name: 's', type: 'string' }], returns: 'int' },
    hints: [
      'The ways to decode a prefix come from the prefix one digit shorter and the one two digits shorter.',
    ],
    solution:
      'Let `ways[i]` count decodings of the first i digits. Add `ways[i−1]` when digit i is not 0, and `ways[i−2]` when the last two digits form 10–26. O(n).',
    python: `def num_decodings(s):
    prev2, prev = 1, 1 if s[0] != "0" else 0
    for i in range(1, len(s)):
        cur = prev if s[i] != "0" else 0
        if 10 <= int(s[i - 1:i + 1]) <= 26:
            cur += prev2
        prev2, prev = prev, cur
    return prev
`,
    solve: (s: string) => {
      const ways = [1, s.startsWith('0') ? 0 : 1];
      for (let i = 2; i <= s.length; i++) {
        const two = Number(s.slice(i - 2, i));
        ways[i] =
          (s[i - 1] !== '0' ? ways[i - 1]! : 0) + (two >= 10 && two <= 26 ? ways[i - 2]! : 0);
      }
      return ways[s.length];
    },
    samples: [['12'], ['226']],
    hidden: [
      ['0'],
      ['06'],
      ['10'],
      ['100'],
      ['1'.repeat(40)],
      ['2611055971756562'],
      [r.word(40, '0123456789')],
      [r.word(40, '12')],
    ],
  },
];

/** Random intervals that often overlap. */
function intervalCase(n: number, max: number): number[][] {
  return Array.from({ length: n }, () => {
    const s = r.int(0, max - 1);
    return [s, Math.min(max, s + r.int(0, Math.ceil(max / n) * 2))];
  });
}

function distinctSorted(n: number): number[] {
  return [...new Set(r.ints(n, -999999999, 999999999))].sort((a, b) => a - b);
}

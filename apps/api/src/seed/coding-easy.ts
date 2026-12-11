import { random } from './random.js';
import type { CodingSeed } from './types.js';

const r = random(101);

/** Twelve easy coding questions of the starter set (task 3.9). */
export const easyCoding: CodingSeed[] = [
  {
    title: 'Largest number in a list',
    difficulty: 'EASY',
    topics: ['arrays'],
    statement: `Given a list of whole numbers \`nums\`, return the largest one.

**Constraints**
- 1 ≤ length of \`nums\` ≤ 10⁵
- −10⁹ ≤ \`nums[i]\` ≤ 10⁹`,
    signature: { name: 'maxValue', params: [{ name: 'nums', type: 'int[]' }], returns: 'int' },
    hints: ['Keep the best value seen so far as you walk through the list.'],
    solution:
      'Start with the first number and compare every other number with it, keeping the larger. One pass: O(n) time, O(1) extra space.',
    python: `def max_value(nums):
    best = nums[0]
    for x in nums:
        if x > best:
            best = x
    return best
`,
    solve: (nums: number[]) => nums.reduce((a, b) => Math.max(a, b)),
    samples: [[[3, 9, 2, 7]], [[-5, -2, -9]]],
    hidden: [
      [[42]],
      [[-1000000000, -999999999]],
      [[1000000000, 5, 1000000000]],
      [r.ints(1000, -1e9, 1e9)],
      [r.ints(100000, -1000, 1000)],
    ],
  },
  {
    title: 'Reverse a string',
    difficulty: 'EASY',
    topics: ['strings', 'two-pointers'],
    statement: `Return the string \`s\` written backwards.

**Constraints**
- 0 ≤ length of \`s\` ≤ 10⁵
- \`s\` contains printable ASCII characters only`,
    signature: { name: 'reverse', params: [{ name: 's', type: 'string' }], returns: 'string' },
    hints: ['Swap the first and last characters, then move both ends inwards.'],
    solution:
      'Build the result from the last character to the first, or swap characters from both ends of a copy. O(n) time.',
    python: `def reverse(s):
    return s[::-1]
`,
    solve: (s: string) => [...s].reverse().join(''),
    samples: [['hello'], ['A man, a plan']],
    hidden: [[''], ['x'], ['ab'], ['  spaces  '], [r.word(1000)], [r.word(100000, 'abc XYZ!?')]],
  },
  {
    title: 'Count the vowels',
    difficulty: 'EASY',
    topics: ['strings'],
    statement: `Return how many vowels (\`a\`, \`e\`, \`i\`, \`o\`, \`u\`, in either case) the string \`s\` has.

**Constraints**
- 0 ≤ length of \`s\` ≤ 10⁵
- \`s\` contains printable ASCII characters only`,
    signature: { name: 'countVowels', params: [{ name: 's', type: 'string' }], returns: 'int' },
    hints: ['Lower-case each character before you compare it.'],
    solution: 'Walk through the string and count characters that are one of `aeiouAEIOU`. O(n).',
    python: `def count_vowels(s):
    return sum(1 for c in s if c in "aeiouAEIOU")
`,
    solve: (s: string) => [...s].filter((c) => 'aeiouAEIOU'.includes(c)).length,
    samples: [['Hello World'], ['rhythm']],
    hidden: [[''], ['AEIOUaeiou'], ['y'], [r.word(5000, 'abcdefghijklmnopqrstuvwxyzAEIOU ')]],
  },
  {
    title: 'Palindrome check',
    difficulty: 'EASY',
    topics: ['strings', 'two-pointers'],
    statement: `A phrase is a palindrome if it reads the same forwards and backwards after you keep only letters and digits and ignore case.

Return \`true\` if \`s\` is a palindrome, otherwise \`false\`. An empty phrase is a palindrome.

**Constraints**
- 0 ≤ length of \`s\` ≤ 10⁵
- \`s\` contains printable ASCII characters only`,
    signature: { name: 'isPalindrome', params: [{ name: 's', type: 'string' }], returns: 'bool' },
    hints: [
      'Use two pointers, one at each end.',
      'Skip characters that are not letters or digits.',
    ],
    solution:
      'Move a left and a right pointer towards each other, skipping anything that is not a letter or digit, and compare the lower-cased characters. O(n) time, O(1) space.',
    python: `def is_palindrome(s):
    kept = [c.lower() for c in s if c.isascii() and c.isalnum()]
    return kept == kept[::-1]
`,
    solve: (s: string) => {
      const kept = s.toLowerCase().replace(/[^a-z0-9]/g, '');
      return kept === [...kept].reverse().join('');
    },
    samples: [['A man, a plan, a canal: Panama'], ['race a car']],
    hidden: [[''], [' .,'], ['0P'], ['ab_a'], ['No lemon, no melon'], ['x'.repeat(50000)]],
  },
  {
    title: 'FizzBuzz',
    difficulty: 'EASY',
    topics: ['math', 'strings'],
    statement: `Return a list of the numbers from 1 to \`n\` as text, except:

- multiples of 3 become \`"Fizz"\`,
- multiples of 5 become \`"Buzz"\`,
- multiples of both become \`"FizzBuzz"\`.

**Constraints**
- 1 ≤ \`n\` ≤ 10⁴`,
    signature: { name: 'fizzBuzz', params: [{ name: 'n', type: 'int' }], returns: 'string[]' },
    hints: ['Check divisibility by 15 first.'],
    solution: 'For each i from 1 to n, test i % 15, then i % 3, then i % 5. O(n).',
    python: `def fizz_buzz(n):
    out = []
    for i in range(1, n + 1):
        if i % 15 == 0:
            out.append("FizzBuzz")
        elif i % 3 == 0:
            out.append("Fizz")
        elif i % 5 == 0:
            out.append("Buzz")
        else:
            out.append(str(i))
    return out
`,
    solve: (n: number) =>
      Array.from({ length: n }, (_, k) => {
        const i = k + 1;
        return i % 15 === 0 ? 'FizzBuzz' : i % 3 === 0 ? 'Fizz' : i % 5 === 0 ? 'Buzz' : String(i);
      }),
    samples: [[5], [15]],
    hidden: [[1], [3], [30], [10000]],
  },
  {
    title: 'Two sum',
    difficulty: 'EASY',
    topics: ['arrays', 'hash-map'],
    statement: `Given a list \`nums\` and a number \`target\`, find the two different positions \`i < j\` with \`nums[i] + nums[j] == target\`, and return \`[i, j]\`.

Every input has exactly one such pair.

**Constraints**
- 2 ≤ length of \`nums\` ≤ 10⁴
- −10⁸ ≤ \`nums[i]\`, \`target\` ≤ 10⁸`,
    signature: {
      name: 'twoSum',
      params: [
        { name: 'nums', type: 'int[]' },
        { name: 'target', type: 'int' },
      ],
      returns: 'int[]',
    },
    hints: [
      'For each number x you need to find target − x.',
      'A hash map from value to position finds it in O(1).',
    ],
    solution:
      'Walk through the list keeping a map from value to position. For each x, if target − x is already in the map, you have the pair. O(n) time and space.',
    python: `def two_sum(nums, target):
    seen = {}
    for j, x in enumerate(nums):
        if target - x in seen:
            return [seen[target - x], j]
        seen[x] = j
    return []
`,
    solve: (nums: number[], target: number) => {
      const seen = new Map<number, number>();
      for (const [j, x] of nums.entries()) {
        const i = seen.get(target - x);
        if (i !== undefined) return [i, j];
        seen.set(x, j);
      }
      return [];
    },
    samples: [
      [[2, 7, 11, 15], 9],
      [[3, 2, 4], 6],
    ],
    hidden: [[[5, 5], 10], [[-3, 4, 3, 90], 0], ...[50, 1000, 10000].map((n) => twoSumCase(n))],
  },
  {
    title: 'Running sum',
    difficulty: 'EASY',
    topics: ['arrays', 'prefix-sum'],
    statement: `Return a list where position \`i\` holds \`nums[0] + nums[1] + … + nums[i]\`.

**Constraints**
- 1 ≤ length of \`nums\` ≤ 10⁴
- −10⁴ ≤ \`nums[i]\` ≤ 10⁴`,
    signature: { name: 'runningSum', params: [{ name: 'nums', type: 'int[]' }], returns: 'int[]' },
    hints: ['Each answer is the previous answer plus one number.'],
    solution: 'Keep a running total and append it after adding each number. O(n).',
    python: `def running_sum(nums):
    out, total = [], 0
    for x in nums:
        total += x
        out.append(total)
    return out
`,
    solve: (nums: number[]) => {
      let total = 0;
      return nums.map((x) => (total += x));
    },
    samples: [[[1, 2, 3, 4]], [[3, -1, 0, 2]]],
    hidden: [[[7]], [[-10000, -10000]], [r.ints(10000, -10000, 10000)]],
  },
  {
    title: 'Balanced brackets',
    difficulty: 'EASY',
    topics: ['stack', 'strings'],
    statement: `The string \`s\` contains only the characters \`()[]{}\`. Return \`true\` if every bracket is closed by the same kind of bracket in the right order.

**Constraints**
- 0 ≤ length of \`s\` ≤ 10⁵`,
    signature: { name: 'isBalanced', params: [{ name: 's', type: 'string' }], returns: 'bool' },
    hints: [
      'Push opening brackets on a stack.',
      'A closing bracket must match the top of the stack.',
    ],
    solution:
      'Push each opening bracket. On a closing bracket, the stack must be non-empty and its top must be the matching opener; pop it. At the end the stack must be empty. O(n).',
    python: `def is_balanced(s):
    pairs = {")": "(", "]": "[", "}": "{"}
    stack = []
    for c in s:
        if c in pairs:
            if not stack or stack.pop() != pairs[c]:
                return False
        else:
            stack.append(c)
    return not stack
`,
    solve: (s: string) => {
      const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
      const stack: string[] = [];
      for (const c of s) {
        if (c in pairs) {
          if (stack.pop() !== pairs[c]) return false;
        } else stack.push(c);
      }
      return stack.length === 0;
    },
    samples: [['()[]{}'], ['([)]']],
    hidden: [
      [''],
      ['('],
      [')'],
      ['{[]}'],
      ['(('.repeat(25000) + '))'.repeat(25000)],
      ['([{}])'.repeat(10000)],
      ['([{}])'.repeat(10000) + ']'],
    ],
  },
  {
    title: 'Merge two sorted lists',
    difficulty: 'EASY',
    topics: ['arrays', 'two-pointers', 'sorting'],
    statement: `\`a\` and \`b\` are each sorted from smallest to largest. Return one sorted list with all their numbers.

**Constraints**
- 0 ≤ length of \`a\`, \`b\` ≤ 10⁴
- −10⁹ ≤ each number ≤ 10⁹`,
    signature: {
      name: 'mergeSorted',
      params: [
        { name: 'a', type: 'int[]' },
        { name: 'b', type: 'int[]' },
      ],
      returns: 'int[]',
    },
    hints: ['Compare the front of each list and take the smaller one.'],
    solution:
      'Keep one pointer in each list and repeatedly take the smaller front value; then copy whatever is left. O(n + m).',
    python: `def merge_sorted(a, b):
    i = j = 0
    out = []
    while i < len(a) and j < len(b):
        if a[i] <= b[j]:
            out.append(a[i]); i += 1
        else:
            out.append(b[j]); j += 1
    return out + a[i:] + b[j:]
`,
    solve: (a: number[], b: number[]) => [...a, ...b].sort((x, y) => x - y),
    samples: [
      [
        [1, 3, 5],
        [2, 4, 6],
      ],
      [[], [0]],
    ],
    hidden: [
      [[], []],
      [
        [1, 1, 1],
        [1, 1],
      ],
      [
        [-5, 10],
        [-7, -6, 11],
      ],
      [sorted(r.ints(10000, -1e9, 1e9)), sorted(r.ints(9000, -1e9, 1e9))],
    ],
  },
  {
    title: 'Second largest value',
    difficulty: 'EASY',
    topics: ['arrays'],
    statement: `Return the largest value in \`nums\` that is strictly smaller than the maximum. If there is none (all values are equal), return \`-1\`.

**Constraints**
- 1 ≤ length of \`nums\` ≤ 10⁵
- 0 ≤ \`nums[i]\` ≤ 10⁹`,
    signature: { name: 'secondLargest', params: [{ name: 'nums', type: 'int[]' }], returns: 'int' },
    hints: ['Track the largest and the second largest distinct values in one pass.'],
    solution:
      'Keep `first` and `second`. A value bigger than `first` pushes `first` down to `second`; a value strictly between them replaces `second`. O(n).',
    python: `def second_largest(nums):
    first, second = -1, -1
    for x in nums:
        if x > first:
            first, second = x, first
        elif first > x > second:
            second = x
    return second
`,
    solve: (nums: number[]) => {
      const max = nums.reduce((a, b) => Math.max(a, b));
      const below = nums.filter((x) => x < max);
      return below.length === 0 ? -1 : below.reduce((a, b) => Math.max(a, b));
    },
    samples: [[[3, 5, 1, 5]], [[7, 7, 7]]],
    hidden: [[[0]], [[0, 1]], [[1000000000, 0]], [r.ints(100000, 0, 1e9)], [r.ints(1000, 4, 5)]],
  },
  {
    title: 'Count the words',
    difficulty: 'EASY',
    topics: ['strings'],
    statement: `Words in \`s\` are separated by one or more spaces. There may be spaces at the start and the end. Return the number of words.

**Constraints**
- 0 ≤ length of \`s\` ≤ 10⁵
- \`s\` contains letters, digits and spaces only`,
    signature: { name: 'countWords', params: [{ name: 's', type: 'string' }], returns: 'int' },
    hints: ['A word starts where a non-space follows a space or the start of the text.'],
    solution:
      'Count positions where the character is not a space and the one before it is a space (or it is the first character). O(n).',
    python: `def count_words(s):
    return len(s.split())
`,
    solve: (s: string) => s.split(' ').filter((w) => w.length > 0).length,
    samples: [['hello world'], ['  many   spaces here ']],
    hidden: [
      [''],
      ['     '],
      ['one'],
      [Array.from({ length: 2000 }, () => r.word(r.int(1, 8))).join('  ')],
    ],
  },
  {
    title: 'Power of two',
    difficulty: 'EASY',
    topics: ['math', 'bit-manipulation'],
    statement: `Return \`true\` if \`n\` equals 2ᵏ for some whole number k ≥ 0.

**Constraints**
- −2³¹ ≤ \`n\` ≤ 2³¹ − 1`,
    signature: { name: 'isPowerOfTwo', params: [{ name: 'n', type: 'int' }], returns: 'bool' },
    hints: ['Powers of two have exactly one bit set.', 'What does n & (n − 1) do?'],
    solution:
      'A positive n is a power of two exactly when n & (n − 1) is 0, because that clears the lowest set bit. O(1).',
    python: `def is_power_of_two(n):
    return n > 0 and n & (n - 1) == 0
`,
    solve: (n: number) => n > 0 && (n & (n - 1)) === 0,
    samples: [[16], [12]],
    hidden: [[1], [0], [-16], [2 ** 30], [2147483647], [-2147483648], [536870913]],
  },
];

function sorted(nums: number[]): number[] {
  return nums.sort((a, b) => a - b);
}

/** A list with exactly one pair adding up to the target. */
function twoSumCase(n: number): [number[], number] {
  for (;;) {
    const nums = r.ints(n, -1e8, 1e8);
    const i = r.int(0, n - 2);
    const j = r.int(i + 1, n - 1);
    const target = nums[i]! + nums[j]!;
    const counts = new Map<number, number>();
    let pairs = 0;
    for (const x of nums) {
      pairs += counts.get(target - x) ?? 0;
      counts.set(x, (counts.get(x) ?? 0) + 1);
    }
    if (pairs === 1) return [nums, target];
  }
}

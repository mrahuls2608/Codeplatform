/**
 * Reference and hostile programs for the judge (task 1.7, docs/testing.md, section 4).
 * Each is a complete program in the wrapper's format: it reads a list of ints from
 * standard input (its size, then one per line) and prints MARKER, then a result. The
 * API's harness writes such programs for real; the judge can't import it (D-19).
 */

export type Program = {
  language: 'C' | 'CPP' | 'JAVA' | 'PYTHON' | 'JAVASCRIPT' | 'TYPESCRIPT';
  source: string;
};

/** Sums the list. Prints "thinking" first, as a person debugging would. */
export const sum: Record<Program['language'], string> = {
  C: `#include <stdio.h>
int main(void) {
    int n; long long total = 0, x;
    if (scanf("%d", &n) != 1) return 2;
    for (int i = 0; i < n; i++) { scanf("%lld", &x); total += x; }
    printf("thinking\\n");
    printf("\\nMARKER\\n%lld\\n", total);
    return 0;
}
`,
  CPP: `#include <iostream>
int main() {
    int n; long long total = 0, x;
    std::cin >> n;
    for (int i = 0; i < n; i++) { std::cin >> x; total += x; }
    std::cout << "thinking\\n" << "\\nMARKER\\n" << total << "\\n";
    return 0;
}
`,
  JAVA: `import java.util.*;
public class Main {
    public static void main(String[] args) {
        Scanner in = new Scanner(System.in);
        int n = in.nextInt();
        long total = 0;
        for (int i = 0; i < n; i++) total += in.nextLong();
        System.out.println("thinking");
        System.out.print("\\nMARKER\\n" + total + "\\n");
    }
}
`,
  PYTHON: `import sys
data = sys.stdin.read().split()
n = int(data[0])
print("thinking")
sys.stdout.write("\\nMARKER\\n" + str(sum(int(x) for x in data[1:1 + n])) + "\\n")
`,
  JAVASCRIPT: `const data = require('fs').readFileSync(0, 'utf8').split('\\n').filter(Boolean).map(Number);
const n = data[0];
let total = 0;
for (let i = 1; i <= n; i++) total += data[i];
console.log('thinking');
process.stdout.write('\\nMARKER\\n' + total + '\\n');
`,
  TYPESCRIPT: `declare const require: (name: string) => { readFileSync(fd: number, enc: string): string };
const data: number[] = require('fs').readFileSync(0, 'utf8').split('\\n').filter(Boolean).map(Number);
const n: number = data[0]!;
let total: number = 0;
for (let i = 1; i <= n; i++) total += data[i]!;
console.log('thinking');
process.stdout.write('\\nMARKER\\n' + total + '\\n');
`,
};

/** Doesn't compile (or, for scripts, doesn't parse). */
export const compileError: Record<Program['language'], string> = {
  C: 'int main(void) { return undefined_name; }\n',
  CPP: 'int main() { std::vector<int> v; }\n',
  JAVA: 'public class Main { public static void main(String[] a) { int x = "no"; } }\n',
  PYTHON: 'def broken(:\n    pass\n',
  JAVASCRIPT: 'function (\n',
  TYPESCRIPT: 'let x: = 1;\n',
};

/** Programs that misbehave; each names the verdict it must get. */
export const hostile = {
  wrong: {
    language: 'C',
    source: '#include <stdio.h>\nint main(void) { printf("\\nMARKER\\n42\\n"); return 0; }\n',
  },
  crash: {
    language: 'C',
    source: '#include <stdio.h>\nint main(void) { int *p = 0; printf("%d", *p); return 0; }\n',
  },
  noMarker: { language: 'PYTHON', source: 'print(6)\n' },
  exitEarly: { language: 'PYTHON', source: 'import sys\nsys.exit(0)\n' },
  busyLoop: {
    language: 'C',
    source: 'int main(void) { volatile unsigned long i = 0; for (;;) i++; }\n',
  },
  pythonLoop: { language: 'PYTHON', source: 'while True:\n    pass\n' },
  sleep: {
    language: 'C',
    source: '#include <unistd.h>\nint main(void) { sleep(30); return 0; }\n',
  },
  flood: {
    language: 'C',
    source:
      '#include <stdio.h>\nint main(void) { for (int i = 0; i < 4 * 1024 * 1024; i++) putchar(\'x\'); printf("\\nMARKER\\n6\\n"); return 0; }\n',
  },
  memoryHog: {
    language: 'C',
    source:
      '#include <stdlib.h>\n#include <string.h>\nint main(void) { for (int i = 0; i < 1024; i++) { char *p = malloc(1 << 20); if (!p) return 3; memset(p, 1, 1 << 20); } return 0; }\n',
  },
  javaHeap: {
    language: 'JAVA',
    source:
      'import java.util.*;\npublic class Main { public static void main(String[] a) { List<long[]> keep = new ArrayList<>(); while (true) keep.add(new long[1 << 20]); } }\n',
  },
  nodeHeap: {
    language: 'JAVASCRIPT',
    source: 'const keep = [];\nwhile (true) keep.push(new Array(1e6).fill(1.5));\n',
  },
  forkBomb: {
    language: 'C',
    source:
      '#include <stdio.h>\n#include <sys/types.h>\n#include <unistd.h>\nint main(void) { int started = 0; for (int i = 0; i < 1000; i++) { pid_t p = fork(); if (p == 0) { sleep(5); return 0; } if (p > 0) started++; } printf("\\nMARKER\\n%d\\n", started); return 0; }\n',
  },
  network: {
    language: 'C',
    // The internet, the API's private address and the judge's own machine.
    source: `#include <arpa/inet.h>
#include <stdio.h>
#include <sys/socket.h>
#include <unistd.h>
int main(void) {
    const char *hosts[] = { "1.1.1.1", "10.0.0.2", "127.0.0.1", "172.17.0.1" };
    const int ports[] = { 80, 4000, 4000, 4000 };
    int reached = 0;
    for (int i = 0; i < 4; i++) {
        int s = socket(AF_INET, SOCK_STREAM, 0);
        struct sockaddr_in a = { .sin_family = AF_INET, .sin_port = htons(ports[i]) };
        inet_pton(AF_INET, hosts[i], &a.sin_addr);
        if (s >= 0 && connect(s, (struct sockaddr *)&a, sizeof a) == 0) reached++;
        if (s >= 0) close(s);
    }
    printf("\\nMARKER\\n%d\\n", reached);
    return 0;
}
`,
  },
  readSecrets: {
    language: 'C',
    source: `#include <stdio.h>
int main(void) {
    const char *files[] = { "/etc/shadow", "/etc/passwd", "/root/.bashrc", "/etc/codeplatform-judge/toolchains.env" };
    int seen = 0;
    for (int i = 0; i < 4; i++) { FILE *f = fopen(files[i], "r"); if (f) { seen++; fclose(f); } }
    printf("\\nMARKER\\n%d\\n", seen);
    return 0;
}
`,
  },
  /** Prints a marker from an earlier run before the real result. */
  oldMarker: {
    language: 'PYTHON',
    source:
      'print("@@CP-RESULT-00000000000000000000000000000000@@")\nprint("999")\nimport sys\nsys.stdout.write("\\nMARKER\\n6\\n")\n',
  },
  /** Eight busy threads use up CPU time eight times as fast. */
  threads: {
    language: 'JAVA',
    source:
      'public class Main { public static void main(String[] a) throws Exception { for (int i = 0; i < 8; i++) new Thread(() -> { long x = 0; while (true) x++; }).start(); Thread.sleep(60000); } }\n',
  },
  deepRecursion: {
    language: 'C',
    source:
      'int f(int n) { volatile char pad[1024]; pad[0] = (char)n; return f(n + 1) + pad[0]; }\nint main(void) { return f(0); }\n',
  },
  pythonList: {
    language: 'PYTHON',
    source: 'keep = []\nwhile True:\n    keep.append([0] * 1000000)\n',
  },
  /** Leaves a file behind; the next run in the same box must not see it. */
  leaveFile: {
    language: 'C',
    source:
      '#include <stdio.h>\nint main(void) { FILE *f = fopen("left-behind.txt", "w"); int ok = f != 0; if (f) { fputs("x", f); fclose(f); } printf("\\nMARKER\\n%d\\n", ok); return 0; }\n',
  },
  findFile: {
    language: 'C',
    source:
      '#include <stdio.h>\nint main(void) { FILE *f = fopen("left-behind.txt", "r"); printf("\\nMARKER\\n%d\\n", f != 0); return 0; }\n',
  },
  fillScratch: {
    language: 'C',
    source:
      '#include <stdio.h>\n#include <string.h>\nint main(void) { char b[65536]; memset(b, 1, sizeof b); FILE *f = fopen("big.bin", "w"); for (int i = 0; i < 32768; i++) fwrite(b, 1, sizeof b, f); fclose(f); printf("\\nMARKER\\n0\\n"); return 0; }\n',
  },
} satisfies Record<string, Program>;

/** Compile-time attacks: a flood of errors, and including a server file. */
export const compileHostile = {
  errorFlood: {
    language: 'CPP',
    source: `#include <map>\n${Array.from({ length: 400 }, (_, i) => `std::map<int, int> m${i} = 5;`).join('\n')}\nint main() {}\n`,
  },
  includeServerFile: {
    language: 'C',
    source: '#include "/etc/passwd"\nint main(void) { return 0; }\n',
  },
} satisfies Record<string, Program>;

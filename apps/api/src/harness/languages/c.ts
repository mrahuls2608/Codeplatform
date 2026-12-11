import { parseType, type BaseType, type Signature } from '../types.js';

const cTypes = {
  int: 'int',
  long: 'long long',
  double: 'double',
  bool: 'bool',
  string: 'char*',
} as const;
const zero = { int: '0', long: '0', double: '0.0', bool: 'false', string: '""' } as const;

function cType(base: BaseType, depth: number): string {
  return cTypes[base] + '*'.repeat(depth);
}

/**
 * C has no list type. Following the usual convention, a list is a pointer plus its size, a list of
 * lists also passes each row's size, and a returned list reports its size through extra pointers.
 */
function cParams(name: string, type: string): string[] {
  const { base, depth } = parseType(type);
  if (depth === 0) return [`${cType(base, 0)} ${name}`];
  if (depth === 1) return [`${cType(base, 1)} ${name}`, `int ${name}Size`];
  return [`${cType(base, 2)} ${name}`, `int ${name}Size`, `int* ${name}ColSize`];
}

function cReturnParams(type: string): string[] {
  const { depth } = parseType(type);
  if (depth === 0) return [];
  if (depth === 1) return ['int* returnSize'];
  return ['int* returnSize', 'int** returnColumnSizes'];
}

function header(signature: Signature): string {
  const { base, depth } = parseType(signature.returns);
  const params = [
    ...signature.params.flatMap((p) => cParams(p.name, p.type)),
    ...cReturnParams(signature.returns),
  ];
  return `${cType(base, depth)} ${signature.name}(${params.join(', ')})`;
}

export function cStarter(signature: Signature): string {
  const { base, depth } = parseType(signature.returns);
  const notes: string[] = [];
  if (signature.params.some((p) => parseType(p.type).depth > 0))
    notes.push(
      " * A list comes with its size; a list of lists also has each row's size in <name>ColSize.",
    );
  if (depth === 1)
    notes.push(
      ' * Set *returnSize to the number of items you return. Allocate the result with malloc.',
    );
  if (depth === 2)
    notes.push(
      " * Set *returnSize to the number of rows and point *returnColumnSizes at a malloc'd array",
      ' * of row sizes. Allocate the rows with malloc.',
    );
  const comment = notes.length > 0 ? `/*\n${notes.join('\n')}\n */\n` : '';
  const body =
    depth === 0
      ? `    return ${zero[base]};`
      : depth === 1
        ? '    *returnSize = 0;\n    return NULL;'
        : '    *returnSize = 0;\n    *returnColumnSizes = NULL;\n    return NULL;';
  return `#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

${comment}${header(signature)} {
    // Write your code here
${body}
}
`;
}

/** Statements that read one parameter into cp_<name> (and its sizes). */
function readParam(name: string, type: string): string[] {
  const { base, depth } = parseType(type);
  const v = `cp_${name}`;
  if (depth === 0) return [`${cType(base, 0)} ${v} = cp_read_${base}();`];
  if (depth === 1)
    return [
      `int ${v}Size = cp_read_int();`,
      `${cType(base, 1)} ${v} = malloc(sizeof(${cType(base, 0)}) * (${v}Size > 0 ? ${v}Size : 1));`,
      `for (int i = 0; i < ${v}Size; i++) ${v}[i] = cp_read_${base}();`,
    ];
  return [
    `int ${v}Size = cp_read_int();`,
    `${cType(base, 2)} ${v} = malloc(sizeof(${cType(base, 1)}) * (${v}Size > 0 ? ${v}Size : 1));`,
    `int* ${v}ColSize = malloc(sizeof(int) * (${v}Size > 0 ? ${v}Size : 1));`,
    `for (int i = 0; i < ${v}Size; i++) {`,
    `    ${v}ColSize[i] = cp_read_int();`,
    `    ${v}[i] = malloc(sizeof(${cType(base, 0)}) * (${v}ColSize[i] > 0 ? ${v}ColSize[i] : 1));`,
    `    for (int j = 0; j < ${v}ColSize[i]; j++) ${v}[i][j] = cp_read_${base}();`,
    `}`,
  ];
}

function callArgs(name: string, type: string): string[] {
  const { depth } = parseType(type);
  const v = `cp_${name}`;
  if (depth === 0) return [v];
  if (depth === 1) return [v, `${v}Size`];
  return [v, `${v}Size`, `${v}ColSize`];
}

export function cProgram(signature: Signature, code: string, marker: string): string {
  const { base, depth } = parseType(signature.returns);
  const reads = signature.params.flatMap((p) => readParam(p.name, p.type)).map((s) => `    ${s}`);
  const args = [
    ...signature.params.flatMap((p) => callArgs(p.name, p.type)),
    ...(depth >= 1 ? ['&cp_returnSize'] : []),
    ...(depth === 2 ? ['&cp_returnColumnSizes'] : []),
  ];
  let write: string[];
  if (depth === 0) write = [`cp_put_${base}(cp_result);`];
  else if (depth === 1)
    write = [
      'cp_check_list(cp_result, cp_returnSize);',
      'cp_put_int(cp_returnSize);',
      `for (int i = 0; i < cp_returnSize; i++) cp_put_${base}(cp_result[i]);`,
    ];
  else
    write = [
      'cp_check_list(cp_result, cp_returnSize);',
      'if (cp_returnSize > 0 && cp_returnColumnSizes == NULL) cp_fail("*returnColumnSizes was not set");',
      'cp_put_int(cp_returnSize);',
      'for (int i = 0; i < cp_returnSize; i++) {',
      '    cp_check_list(cp_result[i], cp_returnColumnSizes[i]);',
      '    cp_put_int(cp_returnColumnSizes[i]);',
      `    for (int j = 0; j < cp_returnColumnSizes[i]; j++) cp_put_${base}(cp_result[i][j]);`,
      '}',
    ];
  return `#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

${code}

static char cp_line_buf[64];

static const char* cp_line(void) {
    int c, n = 0;
    while ((c = getchar()) != EOF && c != '\\n')
        if (n < (int)sizeof cp_line_buf - 1) cp_line_buf[n++] = (char)c;
    cp_line_buf[n] = '\\0';
    return cp_line_buf;
}
static int cp_read_int(void) { return (int)strtol(cp_line(), NULL, 10); }
static long long cp_read_long(void) { return strtoll(cp_line(), NULL, 10); }
static double cp_read_double(void) { return strtod(cp_line(), NULL); }
static bool cp_read_bool(void) { return strcmp(cp_line(), "1") == 0; }
static char* cp_read_string(void) {
    size_t n = (size_t)strtoull(cp_line(), NULL, 10);
    char* s = malloc(n + 1);
    if (fread(s, 1, n, stdin) != n) exit(3);
    s[n] = '\\0';
    getchar();
    return s;
}
static void cp_fail(const char* why) {
    fflush(stdout);
    fprintf(stderr, "%s\\n", why);
    exit(1);
}
static void cp_check_list(const void* list, int size) {
    if (size < 0) cp_fail("returned a negative size");
    if (size > 0 && list == NULL) cp_fail("returned NULL with a size above 0");
}
static void cp_put_int(int v) { printf("%d\\n", v); }
static void cp_put_long(long long v) { printf("%lld\\n", v); }
static void cp_put_double(double v) { printf("%.17g\\n", v); }
static void cp_put_bool(bool v) { fputs(v ? "1\\n" : "0\\n", stdout); }
static void cp_put_string(const char* v) {
    if (v == NULL) cp_fail("returned NULL instead of a string");
    size_t n = strlen(v);
    printf("%zu\\n", n);
    fwrite(v, 1, n, stdout);
    putchar('\\n');
}

int main(void) {
${reads.join('\n')}
${depth >= 1 ? '    int cp_returnSize = 0;\n' : ''}${depth === 2 ? '    int* cp_returnColumnSizes = NULL;\n' : ''}    ${cType(base, depth)} cp_result = ${signature.name}(${args.join(', ')});
    printf("\\n${marker}\\n");
${write.map((s) => `    ${s}`).join('\n')}
    fflush(stdout);
    return 0;
}
`;
}

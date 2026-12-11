import { parseType, type BaseType, type Signature } from '../types.js';

const cppTypes = {
  int: 'int',
  long: 'long long',
  double: 'double',
  bool: 'bool',
  string: 'string',
} as const;
const zero = { int: '0', long: '0', double: '0.0', bool: 'false', string: '""' } as const;

function cppType(type: string, ns = ''): string {
  const { base, depth } = parseType(type);
  let text = base === 'string' ? `${ns}string` : cppTypes[base];
  for (let i = 0; i < depth; i++) text = `${ns}vector<${text}>`;
  return text;
}

function paramType(type: string): string {
  return parseType(type).depth > 0 ? `${cppType(type)}&` : cppType(type);
}

export function cppStarter(signature: Signature): string {
  const params = signature.params.map((p) => `${paramType(p.type)} ${p.name}`).join(', ');
  const { base, depth } = parseType(signature.returns);
  const value = depth > 0 ? '{}' : zero[base];
  return `#include <bits/stdc++.h>
using namespace std;

class Solution {
public:
    ${cppType(signature.returns)} ${signature.name}(${params}) {
        // Write your code here
        return ${value};
    }
};
`;
}

function reader(base: BaseType, depth: number): string {
  if (depth === 0) return `cp_harness::read_${base}()`;
  const element = cppType(`${base}${'[]'.repeat(depth - 1)}`, 'std::');
  return `cp_harness::read_list<${element}>([] { return ${reader(base, depth - 1)}; })`;
}

export function cppProgram(signature: Signature, code: string, marker: string): string {
  const reads = signature.params
    .map((p) => {
      const t = parseType(p.type);
      return `    ${cppType(p.type, 'std::')} cp_a_${p.name} = ${reader(t.base, t.depth)};`;
    })
    .join('\n');
  const args = signature.params.map((p) => `cp_a_${p.name}`).join(', ');
  return `${code}

#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

namespace cp_harness {
static std::string line() {
    std::string s;
    int c;
    while ((c = std::getchar()) != EOF && c != '\\n') s.push_back(static_cast<char>(c));
    return s;
}
static int read_int() { return static_cast<int>(std::strtol(line().c_str(), nullptr, 10)); }
static long long read_long() { return std::strtoll(line().c_str(), nullptr, 10); }
static double read_double() { return std::strtod(line().c_str(), nullptr); }
static bool read_bool() { return line() == "1"; }
static std::string read_string() {
    std::size_t n = std::strtoull(line().c_str(), nullptr, 10);
    std::string s(n, '\\0');
    if (n > 0 && std::fread(&s[0], 1, n, stdin) != n) std::exit(3);
    std::getchar();
    return s;
}
template <typename T, typename F>
static std::vector<T> read_list(F item) {
    int n = read_int();
    std::vector<T> v;
    v.reserve(n);
    for (int i = 0; i < n; i++) v.push_back(item());
    return v;
}
static std::string out;
static void put(int v) { out += std::to_string(v); out += '\\n'; }
static void put(long long v) { out += std::to_string(v); out += '\\n'; }
static void put(double v) { char b[64]; std::snprintf(b, sizeof b, "%.17g", v); out += b; out += '\\n'; }
static void put(bool v) { out += v ? "1\\n" : "0\\n"; }
static void put(const std::string& v) { out += std::to_string(v.size()); out += '\\n'; out += v; out += '\\n'; }
template <typename T>
static void put(const std::vector<T>& v) {
    out += std::to_string(v.size());
    out += '\\n';
    for (const auto& item : v) put(static_cast<T>(item));
}
}  // namespace cp_harness

int main() {
${reads}
    ${cppType(signature.returns, 'std::')} cp_result = Solution().${signature.name}(${args});
    cp_harness::out = "\\n${marker}\\n";
    cp_harness::put(cp_result);
    std::fflush(stdout);
    std::fwrite(cp_harness::out.data(), 1, cp_harness::out.size(), stdout);
    return 0;
}
`;
}

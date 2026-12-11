import { randomBytes } from 'node:crypto';

import { cProgram, cStarter } from './languages/c.js';
import { cppProgram, cppStarter } from './languages/cpp.js';
import { javaProgram, javaStarter } from './languages/java.js';
import { javascriptProgram, javascriptStarter, typescriptStarter } from './languages/javascript.js';
import { pythonProgram, pythonStarter } from './languages/python.js';
import type { Language, Signature } from './types.js';

export * from './types.js';
export { argsProblem, encodeArgs, encodeValue, valueProblem } from './values.js';

const starters: Record<Language, (s: Signature) => string> = {
  C: cStarter,
  CPP: cppStarter,
  JAVA: javaStarter,
  PYTHON: pythonStarter,
  JAVASCRIPT: javascriptStarter,
  TYPESCRIPT: typescriptStarter,
};

const programs: Record<Language, (s: Signature, code: string, marker: string) => string> = {
  C: cProgram,
  CPP: cppProgram,
  JAVA: javaProgram,
  PYTHON: pythonProgram,
  JAVASCRIPT: javascriptProgram,
  TYPESCRIPT: javascriptProgram,
};

/** The code a person sees before they've written anything. */
export function starterCode(signature: Signature, language: Language): string {
  return starters[language](signature);
}

/** A marker the person's code can't guess, so their own output can't fake a result. */
export function newMarker(): string {
  return `@@CP-RESULT-${randomBytes(16).toString('hex')}@@`;
}

/** The full program the judge compiles: the person's code plus a wrapper that reads and prints. */
export function buildProgram(
  signature: Signature,
  language: Language,
  code: string,
  marker: string,
): string {
  return programs[language](signature, code, marker);
}

/** The file name each language's compiler expects. */
export const sourceFile: Record<Language, string> = {
  C: 'main.c',
  CPP: 'main.cpp',
  JAVA: 'Main.java',
  PYTHON: 'main.py',
  JAVASCRIPT: 'main.js',
  TYPESCRIPT: 'main.ts',
};

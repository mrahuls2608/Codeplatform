import { z } from 'zod';

/** The value types a question can use. Lists nest at most two deep. */
export const baseTypes = ['int', 'long', 'double', 'bool', 'string'] as const;
export type BaseType = (typeof baseTypes)[number];

export const valueTypes = baseTypes.flatMap((base) => [base, `${base}[]`, `${base}[][]`]) as [
  string,
  ...string[],
];

export type ParsedType = {
  base: BaseType;
  /** 0 for a single value, 1 for a list, 2 for a list of lists. */
  depth: 0 | 1 | 2;
};

export function parseType(type: string): ParsedType {
  const match = /^(int|long|double|bool|string)((?:\[\]){0,2})$/.exec(type);
  if (!match) throw new Error(`Unknown type: ${type}`);
  return { base: match[1] as BaseType, depth: (match[2]!.length / 2) as 0 | 1 | 2 };
}

/** Names no language lets us use for a function or a parameter. */
const reserved = new Set(
  (
    'abstract and as assert async auto await bool boolean break byte case catch char class const constexpr ' +
    'continue debugger def default del delete do double elif else enum eval except export extends extern false ' +
    'final finally float for friend from function global goto if implements import in inline instanceof int ' +
    'interface is lambda let long main namespace native new nonlocal None not null operator or package pass ' +
    'private protected public raise register restrict return short signed sizeof static string struct super ' +
    'switch synchronized template this throw throws transient true try typedef typeof union unsigned using var ' +
    'virtual void volatile while with yield Solution System Math Object String Integer Long Double Boolean ' +
    'List Map Set vector std sys print input len list dict str require process module exports undefined NaN ' +
    'Infinity arguments'
  ).split(' '),
);

const identifier = z
  .string()
  .regex(/^[a-z][A-Za-z0-9]{0,39}$/, 'Use camelCase: a lowercase letter, then letters and digits')
  .refine((name) => !reserved.has(name) && !name.startsWith('cp'), 'This name is reserved');

export const signatureSchema = z
  .object({
    name: identifier,
    params: z
      .array(z.object({ name: identifier, type: z.enum(valueTypes) }))
      .min(1)
      .max(8),
    returns: z.enum(valueTypes),
  })
  .refine(
    (s) => new Set(s.params.map((p) => p.name)).size === s.params.length,
    'Parameter names must be different',
  )
  .refine(
    (s) => s.params.every((p) => p.name !== s.name),
    'A parameter cannot share the function name',
  );

export type Signature = z.infer<typeof signatureSchema>;

export const languages = ['C', 'CPP', 'JAVA', 'PYTHON', 'JAVASCRIPT', 'TYPESCRIPT'] as const;
export type Language = (typeof languages)[number];

/** Converts a camelCase name to snake_case, for Python. */
export function snakeCase(name: string): string {
  return name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}

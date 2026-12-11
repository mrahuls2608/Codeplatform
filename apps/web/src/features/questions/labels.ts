import type { components } from '@/lib/api-types';
import type { Tone } from '@/ui/badge';

export type Difficulty = components['schemas']['QuestionSummary']['difficulty'];
export type QuestionDetail = components['schemas']['QuestionDetail'];
export type Language = keyof QuestionDetail['starterCode'];

export const difficultyLabels: Record<Difficulty, string> = {
  EASY: 'Easy',
  MEDIUM: 'Medium',
  HARD: 'Hard',
};
export const difficultyTones: Record<Difficulty, Tone> = {
  EASY: 'success',
  MEDIUM: 'warning',
  HARD: 'danger',
};

export const languageLabels: Record<Language, string> = {
  C: 'C',
  CPP: 'C++',
  JAVA: 'Java',
  PYTHON: 'Python',
  JAVASCRIPT: 'JavaScript',
  TYPESCRIPT: 'TypeScript',
};
export const languageOrder = Object.keys(languageLabels) as Language[];

/** "hash-map" → "Hash map". */
export const topicLabel = (topic: string) =>
  topic.charAt(0).toUpperCase() + topic.slice(1).replaceAll('-', ' ');

/** A value as it would appear in a test: JSON, with long numbers left as written. */
export const showValue = (value: unknown) => JSON.stringify(value);

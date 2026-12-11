import type { Language } from './labels';

/**
 * Code is kept in this browser, per person, question and language (AC-PRAC-3.1).
 * Signing out keeps it; another person on the same browser has their own.
 */
const key = (userId: string | null, questionId: string, language: Language) =>
  `cp:code:${userId ?? 'guest'}:${questionId}:${language}`;
const languageKey = 'cp:language';

const storage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

export function loadCode(userId: string | null, questionId: string, language: Language) {
  return storage()?.getItem(key(userId, questionId, language)) ?? null;
}

export function saveCode(
  userId: string | null,
  questionId: string,
  language: Language,
  code: string | null,
) {
  try {
    if (code === null) storage()?.removeItem(key(userId, questionId, language));
    else storage()?.setItem(key(userId, questionId, language), code);
  } catch {
    // Storage full or blocked: the code still lives in the editor.
  }
}

export function loadLanguage(): Language | null {
  const value = storage()?.getItem(languageKey);
  return value && ['C', 'CPP', 'JAVA', 'PYTHON', 'JAVASCRIPT', 'TYPESCRIPT'].includes(value)
    ? (value as Language)
    : null;
}

export function saveLanguage(language: Language) {
  try {
    storage()?.setItem(languageKey, language);
  } catch {
    // Not worth telling anyone about.
  }
}

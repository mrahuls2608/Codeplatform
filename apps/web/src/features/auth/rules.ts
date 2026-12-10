/**
 * Quick checks in the browser, so people see mistakes when they leave a
 * field. The API makes the final decision (common passwords, taken names)
 * and its messages replace these.
 */

export type SignUpValues = { username: string; email: string; password: string };
export type SignInValues = { email: string; password: string };
export type ForgotValues = { email: string };
export type ResetValues = { password: string };
export type FieldErrors<K extends string> = Partial<Record<K, string>>;

const usernamePattern = /^[A-Za-z][A-Za-z0-9_-]{2,19}$/;
// Deliberately loose: one @, something on each side, a dot in the domain.
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function checkUsername(value: string): string | undefined {
  const v = value.trim();
  if (v === '') return 'Choose a username.';
  if (!usernamePattern.test(v)) {
    return 'Use 3 to 20 letters, digits, hyphens or underscores, starting with a letter.';
  }
  return undefined;
}

export function checkEmail(value: string): string | undefined {
  const v = value.trim();
  if (v === '') return 'Enter your email.';
  if (v.length > 254 || !emailPattern.test(v)) {
    return 'Enter an email address like name@example.com.';
  }
  return undefined;
}

export function checkNewPassword(value: string): string | undefined {
  const length = [...value].length;
  if (length === 0) return 'Choose a password.';
  if (length < 10) return 'Use at least 10 characters.';
  if (length > 128) return 'Use at most 128 characters.';
  return undefined;
}

export function checkCurrentPassword(value: string): string | undefined {
  return value === '' ? 'Enter your password.' : undefined;
}

export function checkSignUp(values: SignUpValues): FieldErrors<keyof SignUpValues> {
  return withoutEmpty({
    username: checkUsername(values.username),
    email: checkEmail(values.email),
    password: checkNewPassword(values.password),
  });
}

export function checkSignIn(values: SignInValues): FieldErrors<keyof SignInValues> {
  return withoutEmpty({
    email: checkEmail(values.email),
    password: checkCurrentPassword(values.password),
  });
}

export function checkForgot(values: ForgotValues): FieldErrors<keyof ForgotValues> {
  return withoutEmpty({ email: checkEmail(values.email) });
}

export function checkReset(values: ResetValues): FieldErrors<keyof ResetValues> {
  return withoutEmpty({ password: checkNewPassword(values.password) });
}

function withoutEmpty<K extends string>(errors: Record<K, string | undefined>): FieldErrors<K> {
  return Object.fromEntries(
    Object.entries(errors).filter(([, message]) => message !== undefined),
  ) as FieldErrors<K>;
}

/** "Try again in 12 minutes." from a Retry-After value in seconds. */
export function waitMessage(seconds: number | undefined): string {
  if (!seconds || seconds <= 0) return 'Wait a few minutes, then try again.';
  if (seconds < 60) {
    return `Try again in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`;
  }
  const minutes = Math.ceil(seconds / 60);
  return `Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
}

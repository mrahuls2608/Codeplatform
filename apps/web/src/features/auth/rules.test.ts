import { describe, expect, test } from 'vitest';
import {
  checkEmail,
  checkNewPassword,
  checkSignIn,
  checkSignUp,
  checkUsername,
  waitMessage,
} from './rules';

describe('sign-up checks in the browser', () => {
  test('a good form has no errors', () => {
    expect(
      checkSignUp({ username: 'ravi_k', email: 'ravi@example.com', password: 'violet-tram-42' }),
    ).toEqual({});
  });

  test('reports every empty field with what to do', () => {
    expect(checkSignUp({ username: '', email: ' ', password: '' })).toEqual({
      username: 'Choose a username.',
      email: 'Enter your email.',
      password: 'Choose a password.',
    });
  });

  test.each(['ab', '2ravi', 'ra vi', 'x'.repeat(21)])('refuses the username %s', (name) => {
    expect(checkUsername(name)).toMatch(/3 to 20/);
  });

  test('trims the username and email like the API', () => {
    expect(checkUsername('  ravi  ')).toBeUndefined();
    expect(checkEmail('  ravi@example.com ')).toBeUndefined();
  });

  test.each(['ravi', 'ravi@', '@example.com', 'ravi@example', 'ra vi@example.com'])(
    'refuses the email %s',
    (email) => {
      expect(checkEmail(email)).toMatch(/name@example.com/);
    },
  );

  test('password length counts characters like the API', () => {
    expect(checkNewPassword('🍋'.repeat(10))).toBeUndefined();
    expect(checkNewPassword('123456789')).toBe('Use at least 10 characters.');
    expect(checkNewPassword('a'.repeat(129))).toBe('Use at most 128 characters.');
  });
});

describe('sign-in checks in the browser', () => {
  test('only asks for something in each field', () => {
    expect(checkSignIn({ email: 'ravi@example.com', password: 'x' })).toEqual({});
    expect(checkSignIn({ email: '', password: '' })).toEqual({
      email: 'Enter your email.',
      password: 'Enter your password.',
    });
  });
});

describe('waitMessage', () => {
  test.each([
    [1, 'Try again in 1 second.'],
    [45, 'Try again in 45 seconds.'],
    [60, 'Try again in 1 minute.'],
    [61, 'Try again in 2 minutes.'],
    [754, 'Try again in 13 minutes.'],
    [undefined, 'Wait a few minutes, then try again.'],
  ])('%s seconds → %s', (seconds, text) => {
    expect(waitMessage(seconds)).toBe(text);
  });
});

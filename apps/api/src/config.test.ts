import { describe, expect, test } from 'vitest';
import { ConfigError, loadConfig } from './config.js';

const valid = {
  APP_URL: 'http://localhost:3000/',
  DATABASE_URL: 'postgres://user:secret@localhost:5432/codeplatform',
};

describe('loadConfig', () => {
  test('fills defaults and keeps only the origin of APP_URL', () => {
    expect(loadConfig(valid)).toEqual({
      env: 'development',
      port: 4000,
      appOrigin: 'http://localhost:3000',
      databaseUrl: valid.DATABASE_URL,
      databasePoolMax: 10,
      logLevel: 'info',
      trustProxy: 'loopback',
      alertEmail: undefined,
      backupsEnabled: false,
      backupRunner: undefined,
      smtpUrl: 'smtp://localhost:1025',
      emailFrom: 'CodePlatform <no-reply@codeplatform.local>',
      oauth: { google: undefined, github: undefined },
    });
  });

  test('reads numbers from text', () => {
    expect(loadConfig({ ...valid, PORT: '8080' }).port).toBe(8080);
  });

  test('names every missing setting in one error', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
    expect(() => loadConfig({})).toThrow(/APP_URL[\s\S]*DATABASE_URL/);
  });

  test('refuses a database URL that is not PostgreSQL', () => {
    expect(() => loadConfig({ ...valid, DATABASE_URL: 'mysql://localhost/db' })).toThrow(
      /DATABASE_URL/,
    );
  });

  test('never repeats secret values in the error', () => {
    const run = () => loadConfig({ ...valid, PORT: 'not-a-port' });
    expect(run).toThrow(/PORT/);
    expect(run).not.toThrow(/secret/);
  });

  test('the result cannot be changed', () => {
    expect(Object.isFrozen(loadConfig(valid))).toBe(true);
  });

  test('production needs a mail server and a sender; empty values count as missing', () => {
    const run = () =>
      loadConfig({ ...valid, NODE_ENV: 'production', SMTP_URL: '', EMAIL_FROM: '' });
    expect(run).toThrow(/SMTP_URL: required in production[\s\S]*EMAIL_FROM: required/);
  });

  test('reads a Gmail SMTP URL without repeating its password in errors', () => {
    const config = loadConfig({
      ...valid,
      NODE_ENV: 'production',
      SMTP_URL: 'smtps://me%40gmail.com:app-pass@smtp.gmail.com:465',
      EMAIL_FROM: 'CodePlatform <me@gmail.com>',
    });
    expect(config.smtpUrl).toBe('smtps://me%40gmail.com:app-pass@smtp.gmail.com:465');
    const run = () => loadConfig({ ...valid, SMTP_URL: 'https://user:app-pass@example.com' });
    expect(run).toThrow(/SMTP_URL/);
    expect(run).not.toThrow(/app-pass/);
  });

  test('turns on Google and GitHub sign-in only when both values are set', () => {
    const config = loadConfig({
      ...valid,
      GOOGLE_CLIENT_ID: 'google-id.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'google-secret',
      GITHUB_CLIENT_ID: '',
      GITHUB_CLIENT_SECRET: '',
    });
    expect(config.oauth.google).toEqual({
      clientId: 'google-id.apps.googleusercontent.com',
      clientSecret: 'google-secret',
    });
    expect(config.oauth.github).toBeUndefined();
  });

  test('half a provider pair is an error that names the missing half', () => {
    const run = () =>
      loadConfig({ ...valid, GITHUB_CLIENT_ID: 'gh-id', GOOGLE_CLIENT_SECRET: 'g-secret-value' });
    expect(run).toThrow(ConfigError);
    expect(run).toThrow('GITHUB_CLIENT_SECRET: set it too, or remove GITHUB_CLIENT_ID');
    expect(run).toThrow('GOOGLE_CLIENT_ID: set it too, or remove GOOGLE_CLIENT_SECRET');
    expect(run).not.toThrow('g-secret-value');
  });

  test('turns on Razorpay only with all three settings', () => {
    expect(loadConfig(valid).razorpay).toBeUndefined();
    const on = loadConfig({
      ...valid,
      RAZORPAY_KEY_ID: 'rzp_test_1',
      RAZORPAY_KEY_SECRET: 'key-secret-value',
      RAZORPAY_WEBHOOK_SECRET: 'hook-secret-value',
    });
    expect(on.razorpay).toEqual({
      keyId: 'rzp_test_1',
      keySecret: 'key-secret-value',
      webhookSecret: 'hook-secret-value',
      apiUrl: 'https://api.razorpay.com',
    });
    const run = () => loadConfig({ ...valid, RAZORPAY_KEY_ID: 'rzp_test_1' });
    expect(run).toThrow('RAZORPAY_KEY_SECRET: set it too');
    expect(run).toThrow('RAZORPAY_WEBHOOK_SECRET: set it too');
  });

  test('reads the alert address and whether backups run', () => {
    const config = loadConfig({
      ...valid,
      ALERT_EMAIL: 'ops@example.com',
      BACKUPS_ENABLED: 'true',
    });
    expect(config.alertEmail).toBe('ops@example.com');
    expect(config.backupsEnabled).toBe(true);
    expect(() => loadConfig({ ...valid, BACKUPS_ENABLED: 'yes' })).toThrow(/BACKUPS_ENABLED/);
    expect(() => loadConfig({ ...valid, ALERT_EMAIL: 'not-an-email' })).toThrow(/ALERT_EMAIL/);
  });

  test('turns on the hosted runner only with an address', () => {
    expect(loadConfig(valid).backupRunner).toBeUndefined();
    const config = loadConfig({
      ...valid,
      BACKUP_RUNNER_URL: 'https://judge0-ce.p.rapidapi.com',
      BACKUP_RUNNER_KEY: 'rapid-key',
      BACKUP_RUNNER_LANGUAGES: 'PYTHON:71,C:50',
    });
    expect(config.backupRunner).toEqual({
      url: 'https://judge0-ce.p.rapidapi.com',
      key: 'rapid-key',
      languages: 'PYTHON:71,C:50',
    });
    expect(() => loadConfig({ ...valid, BACKUP_RUNNER_LANGUAGES: 'RUST:1' })).toThrow(
      /BACKUP_RUNNER_LANGUAGES/,
    );
  });
});

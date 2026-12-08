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
});

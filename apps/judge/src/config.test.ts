import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config.js';

const valid = {
  API_INTERNAL_URL: 'http://api.internal:4000/',
  JUDGE_ID: 'judge-1',
  JUDGE_TOKEN: 'x'.repeat(32),
};

describe('loadConfig', () => {
  it('reads valid settings and applies defaults', () => {
    expect(loadConfig(valid)).toEqual({
      env: 'development',
      apiUrl: 'http://api.internal:4000',
      judgeId: 'judge-1',
      judgeToken: 'x'.repeat(32),
      slots: 1,
      logLevel: 'info',
      sandbox: 'isolate',
      isolate: 'isolate',
      toolchains: {
        opt: '/opt/codeplatform',
        gcc: 'gcc',
        gxx: 'g++',
        javaHome: null,
        python: 'python3',
        node: 'node',
        esbuild: 'esbuild',
      },
    });
  });

  it('refuses running code without a sandbox in production', () => {
    expect(() =>
      loadConfig({ ...valid, NODE_ENV: 'production', JUDGE_SANDBOX: 'process' }),
    ).toThrow(/production must use isolate/);
    expect(loadConfig({ ...valid, JUDGE_SANDBOX: 'process' }).sandbox).toBe('process');
  });

  it('reads the number of slots', () => {
    expect(loadConfig({ ...valid, JUDGE_SLOTS: '4' }).slots).toBe(4);
  });

  it('names every problem without printing secret values', () => {
    const secret = 'short-secret';
    const error = (() => {
      try {
        loadConfig({ JUDGE_ID: 'Judge One', JUDGE_TOKEN: secret, JUDGE_SLOTS: '0' });
      } catch (e) {
        return e;
      }
    })();
    expect(error).toBeInstanceOf(ConfigError);
    const message = (error as Error).message;
    for (const name of ['API_INTERNAL_URL', 'JUDGE_ID', 'JUDGE_TOKEN', 'JUDGE_SLOTS']) {
      expect(message).toContain(name);
    }
    expect(message).not.toContain(secret);
  });

  it('refuses addresses that are not http or https', () => {
    expect(() => loadConfig({ ...valid, API_INTERNAL_URL: 'ftp://api' })).toThrow(ConfigError);
  });
});

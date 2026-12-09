import { pino, type Logger } from 'pino';
import type { Config } from './config.js';

export type { Logger };

/**
 * JSON logs. Never log code, test data, expected values, tokens or emails
 * (docs/architecture.md, section 12). Known secret-bearing fields are redacted
 * as a second line of defense.
 */
export function createLogger(config: Pick<Config, 'logLevel' | 'judgeId'>): Logger {
  return pino({
    level: config.logLevel,
    base: { service: 'judge', judgeId: config.judgeId },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: ['*.token', '*.leaseToken', '*.authorization', '*.code', '*.expected'],
      censor: '[redacted]',
    },
  });
}

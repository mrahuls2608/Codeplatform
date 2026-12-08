import { describe, expect, test } from 'vitest';
import { errorCodes, errorStatus } from '../contracts/errors.js';
import { AppError } from './errors.js';

describe('AppError', () => {
  test('takes its status from the error code table', () => {
    expect(new AppError('NOT_FOUND').status).toBe(404);
    expect(new AppError('EVENT_FULL').status).toBe(409);
    expect(new AppError('TOO_MANY_REQUESTS').status).toBe(429);
  });

  test('has a friendly default message, which can be replaced', () => {
    expect(new AppError('NOT_FOUND').message).toBe("We couldn't find that.");
    expect(new AppError('NOT_FOUND', 'No such contest.').message).toBe('No such contest.');
  });

  test('every code maps to a 4xx or 5xx status', () => {
    for (const code of errorCodes) {
      expect(errorStatus[code]).toBeGreaterThanOrEqual(400);
      expect(errorStatus[code]).toBeLessThan(600);
    }
  });
});

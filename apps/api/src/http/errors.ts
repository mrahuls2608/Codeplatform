import type { ErrorRequestHandler, RequestHandler } from 'express';
import { errorStatus, type ErrorBody, type ErrorCode } from '../contracts/errors.js';

const defaultMessages: Partial<Record<ErrorCode, string>> = {
  VALIDATION_FAILED: 'Check the highlighted fields.',
  NOT_FOUND: "We couldn't find that.",
  BAD_ORIGIN: "This request didn't come from the site.",
  TOO_LARGE: 'That request is too large.',
  TOO_MANY_REQUESTS: 'Too many requests. Try again shortly.',
  INTERNAL: 'Something went wrong on our side. Try again.',
};

/** An error the client is meant to see. Anything else becomes INTERNAL. */
export class AppError extends Error {
  override name = 'AppError';
  readonly status: number;
  readonly fields: Record<string, string> | undefined;
  readonly headers: Record<string, string> | undefined;

  constructor(
    readonly code: ErrorCode,
    message?: string,
    options: { fields?: Record<string, string>; headers?: Record<string, string> } = {},
  ) {
    super(message ?? defaultMessages[code] ?? code);
    this.status = errorStatus[code];
    this.fields = options.fields;
    this.headers = options.headers;
  }
}

export const notFoundHandler: RequestHandler = () => {
  throw new AppError('NOT_FOUND');
};

/** Errors that body-parser and other middleware throw, mapped to our codes. */
function fromMiddleware(err: unknown): AppError | undefined {
  if (typeof err !== 'object' || err === null || !('type' in err)) return undefined;
  switch (err.type) {
    case 'entity.too.large':
      return new AppError('TOO_LARGE');
    case 'entity.parse.failed':
      return new AppError('VALIDATION_FAILED', 'The request body is not valid JSON.');
    case 'encoding.unsupported':
    case 'charset.unsupported':
      return new AppError('VALIDATION_FAILED', 'Send the body as UTF-8 JSON.');
    default:
      return undefined;
  }
}

/** The one error handler. Unknown errors are logged and never shown. */
export const errorHandler: ErrorRequestHandler = (err: unknown, req, res, _next) => {
  const appError = err instanceof AppError ? err : fromMiddleware(err);
  if (!appError) req.log.error({ err }, 'Unhandled error');

  const error = appError ?? new AppError('INTERNAL');
  const body: ErrorBody = {
    error: {
      code: error.code,
      message: error.message,
      ...(error.fields && { fields: error.fields }),
      requestId: typeof req.id === 'string' ? req.id : 'unknown',
    },
  };
  if (error.headers) res.set(error.headers);
  res.status(error.status).json(body);
};

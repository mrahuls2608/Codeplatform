import { z } from 'zod';

/**
 * Every error code the API can return, with its HTTP status
 * (docs/api-spec.md, section 15). Clients branch on `code`, never on `message`.
 */
export const errorStatus = {
  VALIDATION_FAILED: 400,
  BAD_IMPORT: 400,
  BAD_TOKEN: 400,
  NOT_SIGNED_IN: 401,
  WRONG_CREDENTIALS: 401,
  PAYMENT_REQUIRED: 402,
  EMAIL_NOT_VERIFIED: 403,
  NOT_ALLOWED: 403,
  NOT_REGISTERED: 403,
  CANNOT_COMPETE: 403,
  BEING_TESTED: 403,
  MUTED: 403,
  CHAT_CLOSED: 403,
  BAD_ORIGIN: 403,
  NOT_FOUND: 404,
  USERNAME_TAKEN: 409,
  EMAIL_TAKEN: 409,
  ORGANIZATION_REGISTERED: 409,
  WORK_EMAIL_REQUIRED: 409,
  OWNS_WORKSPACE: 409,
  TRANSFER_OPEN: 409,
  NOT_READY_TO_PUBLISH: 409,
  EVENT_LOCKED: 409,
  EVENT_FULL: 409,
  EVENT_NOT_STARTED: 409,
  EVENT_ENDED: 409,
  ATTEMPT_FINISHED: 409,
  MOCK_RUNNING: 409,
  NOT_ENOUGH_QUESTIONS: 409,
  ALREADY_DECIDED: 409,
  PAID_EVENTS_OFF: 409,
  IDEMPOTENCY_CONFLICT: 409,
  LEASE_LOST: 409,
  TOO_LARGE: 413,
  TOO_MANY_REQUESTS: 429,
  INTERNAL: 500,
  PAYMENTS_UNAVAILABLE: 503,
} as const;

export type ErrorCode = keyof typeof errorStatus;

export const errorCodes = Object.keys(errorStatus) as [ErrorCode, ...ErrorCode[]];

export const errorBodySchema = z
  .object({
    error: z.object({
      code: z.enum(errorCodes),
      message: z.string(),
      fields: z.record(z.string(), z.string()).optional(),
      requestId: z.string(),
    }),
  })
  .meta({ id: 'Error', description: 'Every failed request returns this shape.' });

export type ErrorBody = z.infer<typeof errorBodySchema>;

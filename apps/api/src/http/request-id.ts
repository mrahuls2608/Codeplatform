import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

const safeIncomingId = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * Gives every request an ID that appears in logs, in error bodies and in the
 * `X-Request-Id` response header. An incoming ID from the proxy is kept only if
 * it is short and plain, so it can't be used to forge log lines.
 */
export function requestId(req: IncomingMessage, res: ServerResponse): string {
  const incoming = req.headers['x-request-id'];
  const id =
    typeof incoming === 'string' && safeIncomingId.test(incoming)
      ? incoming
      : `req_${randomBytes(8).toString('hex')}`;
  res.setHeader('X-Request-Id', id);
  return id;
}

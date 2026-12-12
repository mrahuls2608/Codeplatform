import { describe, expect, test } from 'vitest';
import { buildContentSecurityPolicy } from './proxy';

describe('Content Security Policy', () => {
  const production = buildContentSecurityPolicy('abc123', false);

  test('allows scripts only with the nonce', () => {
    expect(production).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(production).not.toContain('unsafe-eval');
  });

  test('blocks framing, plugins and foreign forms', () => {
    expect(production).toContain("frame-ancestors 'none'");
    expect(production).toContain("object-src 'none'");
    expect(production).toContain("form-action 'self'");
  });

  test('frames only Razorpay Checkout', () => {
    expect(production).toContain(
      'frame-src https://api.razorpay.com https://checkout.razorpay.com',
    );
  });

  test('upgrades insecure requests on HTTPS pages only', () => {
    expect(production).toContain('upgrade-insecure-requests');
    expect(buildContentSecurityPolicy('n', false, false)).not.toContain(
      'upgrade-insecure-requests',
    );
  });

  test('allows eval only in development, for React debugging', () => {
    expect(buildContentSecurityPolicy('n', true)).toContain("'unsafe-eval'");
  });
});

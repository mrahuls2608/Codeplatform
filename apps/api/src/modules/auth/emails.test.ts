import { describe, expect, test } from 'vitest';
import { resetPasswordEmail, verifyEmail } from './emails.js';

describe('emails', () => {
  test('the verification email says how long the link lasts', () => {
    const email = verifyEmail({ to: 'a@b.co', username: 'ravi', url: 'https://x.test/v?token=t' });
    expect(email.subject).toBe('Confirm your email for CodePlatform');
    expect(email.text).toContain('expires in 24 hours');
    expect(email.text).toContain('https://x.test/v?token=t');
  });

  test('the reset email says it signs people out everywhere', () => {
    const email = resetPasswordEmail({ to: 'a@b.co', username: 'ravi', url: 'https://x.test/r' });
    expect(email.text).toContain('expires in 1 hour');
    expect(email.text).toContain('signs you out everywhere');
  });

  test('HTML escapes what people typed', () => {
    const email = verifyEmail({
      to: 'a@b.co',
      username: '<img src=x onerror=alert(1)>',
      url: 'https://x.test/v?token=t&a="b"',
    });
    expect(email.html).not.toContain('<img');
    expect(email.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(email.html).toContain('href="https://x.test/v?token=t&amp;a=&quot;b&quot;"');
  });
});

import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createSmtpMailer } from '../../src/email/mailer.js';
import { verifyEmail } from '../../src/modules/auth/emails.js';

/**
 * The real Nodemailer transport against Mailpit, the local mail catcher. On
 * servers only SMTP_URL changes (Gmail, Brevo), so this proves the sending code.
 */
describe('SMTP mailer', () => {
  let mailpit: StartedTestContainer;

  beforeAll(async () => {
    mailpit = await new GenericContainer('axllent/mailpit:v1.34.1')
      .withExposedPorts(1025, 8025)
      .withWaitStrategy(Wait.forHttp('/readyz', 8025))
      .start();
  });
  afterAll(() => mailpit?.stop());

  test('delivers a verification email with its text, HTML and sender', async () => {
    const mailer = createSmtpMailer({
      url: `smtp://${mailpit.getHost()}:${mailpit.getMappedPort(1025)}`,
      from: 'CodePlatform <no-reply@codeplatform.test>',
    });
    const url = 'https://codeplatform.test/verify-email?token=abc';
    await mailer.send(verifyEmail({ to: 'ravi@example.com', username: 'ravi', url }));
    mailer.close();

    const api = `http://${mailpit.getHost()}:${mailpit.getMappedPort(8025)}/api/v1`;
    const list = (await (await fetch(`${api}/messages`)).json()) as {
      messages: {
        ID: string;
        Subject: string;
        From: { Address: string };
        To: { Address: string }[];
      }[];
    };
    expect(list.messages).toHaveLength(1);
    const [message] = list.messages;
    expect(message).toMatchObject({
      Subject: 'Confirm your email for CodePlatform',
      From: { Address: 'no-reply@codeplatform.test' },
      To: [{ Address: 'ravi@example.com' }],
    });

    const full = (await (await fetch(`${api}/message/${message!.ID}`)).json()) as {
      Text: string;
      HTML: string;
    };
    expect(full.Text).toContain(url);
    expect(full.HTML).toContain(`href="${url}"`);
  });
});

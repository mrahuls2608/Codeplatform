import { expect } from '@playwright/test';

/** Mailpit's API: the full-stack test reads the emails the real API sent. */
const mailpit = `${process.env.MAILPIT_URL ?? 'http://127.0.0.1:8025'}/api/v1`;

type Summary = { ID: string; Subject: string; To: { Address: string }[] };

/**
 * The link from the newest email to `to` whose subject matches, waiting for it
 * to arrive (the API sends after replying). Returns the path and query.
 */
export async function linkFromEmail(to: string, subject: RegExp): Promise<string> {
  let id: string | undefined;
  await expect
    .poll(
      async () => {
        const query = encodeURIComponent(`to:"${to}"`);
        const found = (await (await fetch(`${mailpit}/search?query=${query}`)).json()) as {
          messages: Summary[];
        };
        id = found.messages.find((m) => subject.test(m.Subject))?.ID;
        return id;
      },
      { message: `an email to ${to} matching ${subject}`, timeout: 15_000 },
    )
    .toBeTruthy();

  const message = (await (await fetch(`${mailpit}/message/${id}`)).json()) as { Text: string };
  const link = /https?:\/\/\S+\?token=[A-Za-z0-9_-]+/.exec(message.Text)?.[0];
  expect(link, 'a link with a token in the email').toBeTruthy();
  const url = new URL(link!);
  return `${url.pathname}${url.search}`;
}

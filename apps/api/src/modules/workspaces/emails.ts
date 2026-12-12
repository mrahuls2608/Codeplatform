import type { Email } from '../../email/mailer.js';

function escape(text: string): string {
  return text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}

function message(
  to: string,
  subject: string,
  heading: string,
  lines: string[],
  button?: { label: string; url: string },
): Email {
  const paragraphs = lines.map((line) => `<p style="margin:0 0 16px">${escape(line)}</p>`).join('');
  const action = button
    ? `<p style="margin:24px 0"><a href="${escape(button.url)}" style="display:inline-block;background:#1b5cb8;color:#ffffff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:bold">${escape(button.label)}</a></p>
<p style="margin:0;font-size:13px;color:#5b6675">If the button doesn't work, copy this address into your browser:<br>${escape(button.url)}</p>`
    : '';
  return {
    to,
    subject,
    text: `${lines.join('\n\n')}\n${button ? `\n${button.label}: ${button.url}\n` : ''}`,
    html: `<!doctype html><html><body style="margin:0;padding:24px;background:#f5f7fa;font-family:Arial,sans-serif;color:#1b2430">
<div style="max-width:480px;margin:0 auto;background:#ffffff;border:1px solid #d9dee5;border-radius:8px;padding:24px">
<h1 style="margin:0 0 16px;font-size:20px">${escape(heading)}</h1>${paragraphs}${action}
</div></body></html>`,
  };
}

/** Step 2 (ACC-6): the registered owner's email must agree. */
export const confirmTransferEmail = (i: {
  to: string;
  account: string;
  toEmail: string;
  url: string;
}) =>
  message(
    i.to,
    `Confirm handing over ${i.account} on CodePlatform`,
    'Confirm the transfer',
    [
      `Someone signed in as the owner of ${i.account} asked to make ${i.toEmail} its new owner.`,
      'Nothing changes until you confirm, the new owner accepts and we approve it. The link expires in 7 days.',
      "If you didn't ask for this, ignore this email and change your password.",
    ],
    { label: 'Confirm transfer', url: i.url },
  );

/** Step 3: the new owner accepts while signed in with this address. */
export const acceptTransferEmail = (i: { to: string; account: string; url: string }) =>
  message(
    i.to,
    `You're invited to own ${i.account} on CodePlatform`,
    'Accept ownership',
    [
      `You've been asked to become the owner of ${i.account}.`,
      'Sign in with this email address, then accept. We review every transfer before it completes. The link expires in 7 days.',
    ],
    { label: 'Accept ownership', url: i.url },
  );

/** An admin started it for a lost email: the registered address can object (AC-ACC-6.4). */
export const objectTransferEmail = (i: {
  to: string;
  account: string;
  toEmail: string;
  url: string;
}) =>
  message(
    i.to,
    `${i.account} is being handed to a new owner`,
    'A transfer was started for your account',
    [
      `Your organization asked us to make ${i.toEmail} the owner of ${i.account}, because the owner's email was lost.`,
      'It completes in 7 days at the earliest. If this is wrong, object now and it stops.',
    ],
    { label: 'Object to the transfer', url: i.url },
  );

export const transferOutcomeEmail = (i: { to: string; account: string; approved: boolean }) =>
  message(
    i.to,
    i.approved ? `${i.account} has a new owner` : `The transfer of ${i.account} did not go ahead`,
    i.approved ? 'Transfer complete' : 'Transfer stopped',
    i.approved
      ? [
          `Ownership of ${i.account} has moved. Its events, payments, team and free events went with it.`,
        ]
      : [`The transfer of ${i.account} was stopped. The owner keeps the account.`],
  );

/** ACC-3: an owner invites someone to the company team. */
export const memberInviteEmail = (i: { to: string; account: string; role: string; url: string }) =>
  message(
    i.to,
    `Join ${i.account} on CodePlatform`,
    `You're invited to ${i.account}`,
    [
      `The owner of ${i.account} invited you to its team as a ${i.role}.`,
      'Sign in with this email address, then accept. The link expires in 7 days.',
    ],
    { label: 'Accept invite', url: i.url },
  );

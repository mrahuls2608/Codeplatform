import type { Email } from '../../email/mailer.js';

/** Escapes text for HTML, so a username can't add markup to an email. */
function escape(text: string): string {
  return text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}

function layout(heading: string, lines: string[], button: { label: string; url: string }) {
  const paragraphs = lines.map((line) => `<p style="margin:0 0 16px">${escape(line)}</p>`).join('');
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f5f7fa;font-family:Arial,sans-serif;color:#1b2430">
<div style="max-width:480px;margin:0 auto;background:#ffffff;border:1px solid #d9dee5;border-radius:8px;padding:24px">
<h1 style="margin:0 0 16px;font-size:20px">${escape(heading)}</h1>${paragraphs}
<p style="margin:24px 0"><a href="${escape(button.url)}" style="display:inline-block;background:#1b5cb8;color:#ffffff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:bold">${escape(button.label)}</a></p>
<p style="margin:0;font-size:13px;color:#5b6675">If the button doesn't work, copy this address into your browser:<br>${escape(button.url)}</p>
</div></body></html>`;
}

export function verifyEmail(input: { to: string; username: string; url: string }): Email {
  const lines = [
    `Hi ${input.username},`,
    'Confirm this email address for your CodePlatform account. The link works once and expires in 24 hours.',
    "If you didn't create an account, ignore this email.",
  ];
  return {
    to: input.to,
    subject: 'Confirm your email for CodePlatform',
    text: `${lines.join('\n\n')}\n\nConfirm your email: ${input.url}\n`,
    html: layout('Confirm your email', lines, { label: 'Confirm email', url: input.url }),
  };
}

export function resetPasswordEmail(input: { to: string; username: string; url: string }): Email {
  const lines = [
    `Hi ${input.username},`,
    'Someone asked to reset the password for your CodePlatform account. The link works once and expires in 1 hour. Resetting signs you out everywhere.',
    "If it wasn't you, ignore this email: your password stays the same.",
  ];
  return {
    to: input.to,
    subject: 'Reset your CodePlatform password',
    text: `${lines.join('\n\n')}\n\nChoose a new password: ${input.url}\n`,
    html: layout('Reset your password', lines, { label: 'Choose a new password', url: input.url }),
  };
}

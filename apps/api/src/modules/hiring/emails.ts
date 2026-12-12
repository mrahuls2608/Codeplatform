import type { Email } from '../../email/mailer.js';

const escape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

/** HIRE-2: a private link that works only when signed in with this address. */
export function hiringInviteEmail(i: {
  to: string;
  company: string;
  title: string;
  minutes: number;
  closesAt: Date;
  url: string;
}): Email {
  const closes = new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(i.closesAt);
  const lines = [
    `${i.company} invited you to take "${i.title}" on CodePlatform.`,
    `You get ${i.minutes} minutes once you start, any time before ${closes} (India time). You can start only once.`,
    'Sign in, or create an account, with this email address to open it. Before you start, we show what is recorded and who sees it.',
  ];
  const paragraphs = lines.map((l) => `<p style="margin:0 0 16px">${escape(l)}</p>`).join('');
  return {
    to: i.to,
    subject: `${i.company} invited you to a coding test`,
    text: `${lines.join('\n\n')}\n\nOpen the test: ${i.url}\n`,
    html: `<!doctype html><html><body style="margin:0;padding:24px;background:#f5f7fa;font-family:Arial,sans-serif;color:#1b2430">
<div style="max-width:480px;margin:0 auto;background:#ffffff;border:1px solid #d9dee5;border-radius:8px;padding:24px">
<h1 style="margin:0 0 16px;font-size:20px">${escape(i.title)}</h1>${paragraphs}
<p style="margin:24px 0"><a href="${escape(i.url)}" style="display:inline-block;background:#1b5cb8;color:#ffffff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:bold">Open the test</a></p>
<p style="margin:0;font-size:13px;color:#5b6675">If the button doesn't work, copy this address into your browser:<br>${escape(i.url)}</p>
</div></body></html>`,
  };
}

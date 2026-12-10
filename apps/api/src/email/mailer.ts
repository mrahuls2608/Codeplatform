import nodemailer from 'nodemailer';

export type Email = {
  to: string;
  subject: string;
  /** Plain text for every mail program. */
  text: string;
  /** Simple HTML with the same content. */
  html: string;
};

export type Mailer = {
  send(email: Email): Promise<void>;
  close(): void;
};

/**
 * Sends through any SMTP server with Nodemailer: Mailpit locally, Gmail or
 * another provider on servers (SMTP_URL). Pooled, so a burst of emails reuses
 * one connection.
 */
export function createSmtpMailer(options: { url: string; from: string }): Mailer {
  const transport = nodemailer.createTransport(options.url, { from: options.from });
  return {
    async send(email) {
      await transport.sendMail({ from: options.from, ...email });
    },
    close() {
      transport.close();
    },
  };
}

/** Keeps emails in memory for tests. */
export function createMemoryMailer(): Mailer & { sent: Email[] } {
  const sent: Email[] = [];
  return {
    sent,
    send(email) {
      sent.push(email);
      return Promise.resolve();
    },
    close() {
      // Nothing to close.
    },
  };
}

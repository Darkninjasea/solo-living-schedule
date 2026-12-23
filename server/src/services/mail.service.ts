import nodemailer, { type Transporter } from 'nodemailer';
import type { AppContext } from '../context.ts';

export type MailKind = 'verify-email' | 'password-reset' | 'partner-invitation';

export interface MailMessage {
  kind: MailKind;
  to: string;
  subject: string;
  text: string;
  html: string;
}

/**
 * Sends the app's few emails. Without SMTP_URL the server has no way to send mail, so messages
 * are written to the server log instead (and kept in memory for development and tests), and
 * the app tells people to share links themselves.
 */
export interface Mailer {
  /** True when messages really leave the server. */
  readonly delivers: boolean;
  send(message: MailMessage): Promise<void>;
}

/** Keeps messages in memory: the default without SMTP, and what tests read links from. */
export class OutboxMailer implements Mailer {
  readonly delivers: boolean;
  readonly sent: MailMessage[] = [];

  constructor(
    private readonly ctx?: AppContext,
    delivers = false,
  ) {
    this.delivers = delivers;
  }

  async send(message: MailMessage): Promise<void> {
    this.sent.push(message);
    if (this.sent.length > 50) this.sent.shift();
    // Links are secrets, so they're logged only outside production.
    if (this.ctx && !this.ctx.config.isProduction) {
      this.ctx.logger.info(
        { mail: { kind: message.kind, to: message.to, subject: message.subject } },
        `Email not configured (SMTP_URL is empty). It would have said:\n${message.text}`,
      );
    } else if (this.ctx) {
      this.ctx.logger.warn(
        { mail: { kind: message.kind } },
        'An email could not be sent because SMTP_URL is not set.',
      );
    }
  }

  last(kind?: MailKind, to?: string): MailMessage | undefined {
    return [...this.sent].reverse().find((m) => (!kind || m.kind === kind) && (!to || m.to === to));
  }
}

export class SmtpMailer implements Mailer {
  readonly delivers = true;
  private readonly transport: Transporter;

  constructor(
    private readonly ctx: AppContext,
    smtpUrl: string,
  ) {
    this.transport = nodemailer.createTransport(smtpUrl);
  }

  async send(message: MailMessage): Promise<void> {
    await this.transport.sendMail({
      from: this.ctx.config.mail.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
  }
}

export function createMailer(ctx: AppContext): Mailer {
  return ctx.config.mail.smtpUrl
    ? new SmtpMailer(ctx, ctx.config.mail.smtpUrl)
    : new OutboxMailer(ctx);
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A plain message with one button: the same words in text and HTML. */
export function buildMail(input: {
  kind: MailKind;
  to: string;
  subject: string;
  greeting: string;
  lines: string[];
  action: { label: string; url: string };
  footer: string;
}): MailMessage {
  const text = [
    input.greeting,
    '',
    ...input.lines,
    '',
    `${input.action.label}: ${input.action.url}`,
    '',
    input.footer,
    '',
    '— SOLO LIVING SCHEDULE',
  ].join('\n');
  const html = `<!doctype html><html><body style="margin:0;background:#080D18;font-family:Segoe UI,Roboto,Arial,sans-serif;color:#F5F8FF">
<div style="max-width:520px;margin:0 auto;padding:32px 24px">
<p style="font-size:13px;letter-spacing:.12em;color:#00D9FF;margin:0 0 24px">SOLO LIVING SCHEDULE</p>
<p style="font-size:16px;margin:0 0 16px">${escapeHtml(input.greeting)}</p>
${input.lines.map((l) => `<p style="font-size:15px;line-height:1.55;color:#C9D3E3;margin:0 0 12px">${escapeHtml(l)}</p>`).join('\n')}
<p style="margin:28px 0"><a href="${escapeHtml(input.action.url)}" style="display:inline-block;background:#00D9FF;color:#080D18;font-weight:600;text-decoration:none;padding:12px 20px;border-radius:10px">${escapeHtml(input.action.label)}</a></p>
<p style="font-size:13px;line-height:1.5;color:#9AA8BC;margin:0 0 8px">If the button doesn't work, copy this address into your browser:<br><span style="word-break:break-all">${escapeHtml(input.action.url)}</span></p>
<p style="font-size:13px;line-height:1.5;color:#9AA8BC;margin:16px 0 0">${escapeHtml(input.footer)}</p>
</div></body></html>`;
  return { kind: input.kind, to: input.to, subject: input.subject, text, html };
}

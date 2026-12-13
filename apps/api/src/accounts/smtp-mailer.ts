import nodemailer, { type Transporter } from 'nodemailer';
import type { Mailer, OtpPurpose } from './types.js';

export interface SmtpMailerOptions {
  /** The Gmail address that sends (GMAIL_USER). */
  user: string;
  /** A Google "App Password" (GMAIL_APP_PASSWORD), not the account password. */
  appPassword: string;
}

/** Sends the codes through Gmail SMTP (port 465, TLS). Nothing is logged, least of all the code. */
export class SmtpMailer implements Mailer {
  private readonly transport: Transporter;
  private readonly from: string;

  constructor(options: SmtpMailerOptions) {
    this.transport = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user: options.user, pass: options.appPassword },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
    this.from = `"RunCheer" <${options.user}>`;
  }

  async sendCode(email: string, code: string, purpose: OtpPurpose, validSeconds: number): Promise<void> {
    const what = purpose === 'REGISTER' ? 'kích hoạt tài khoản' : 'đặt lại mật khẩu';
    await this.transport.sendMail({
      from: this.from,
      to: email,
      subject: `Mã RunCheer: ${code}`,
      text: [
        `Mã ${what} RunCheer của bạn là: ${code}`,
        '',
        `Mã dùng được một lần, hết hạn sau ${validSeconds} giây.`,
        'Nếu bạn không yêu cầu mã này, hãy bỏ qua email.',
      ].join('\n'),
    });
  }

  async sendAlreadyRegistered(email: string): Promise<void> {
    await this.transport.sendMail({
      from: this.from,
      to: email,
      subject: 'RunCheer: email này đã có tài khoản',
      text: [
        'Có người vừa đăng ký RunCheer bằng email này, nhưng email đã có tài khoản.',
        'Nếu là bạn, hãy đăng nhập, hoặc dùng "Quên mật khẩu" nếu không nhớ mật khẩu.',
        'Nếu không phải bạn, hãy bỏ qua email này.',
      ].join('\n'),
    });
  }
}

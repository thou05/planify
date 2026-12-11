import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as path from 'node:path';
import * as tls from 'node:tls';

export interface SendMailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export interface SendMailResult {
  success: boolean;
  deliveryChannel: 'smtp' | 'brevo' | 'console';
  message: string;
  warning?: string;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  private mailProvider = 'smtp';
  private brevoApiKey = '';
  private mailFromEmail = '';
  private smtpHost = '';
  private smtpPort = 587;
  private smtpUser = '';
  private smtpPass = '';
  private smtpFrom = 'Planify <no-reply@planify.app>';
  private smtpSecure = false;
  private readonly isProduction: boolean;

  constructor(private readonly configService: ConfigService) {
    this.isProduction =
      (this.configService.get<string>('NODE_ENV') || process.env.NODE_ENV) ===
      'production';

    this.refreshSmtpConfig();

    if (this.mailProvider === 'brevo') {
      this.logger.log(
        `📧 Email provider: Brevo HTTPS API (From: ${this.mailFromEmail || 'chưa cấu hình'})`,
      );
    } else if (!this.isSmtpConfigured()) {
      this.logger.warn(
        '⚠️ SMTP chưa được cấu hình đầy đủ (thiếu SMTP_HOST, SMTP_USER hoặc SMTP_PASS trong backend/.env). Hệ thống đang dùng Fallback Dev Console Log để hiển thị mã OTP.',
      );
    } else {
      this.logger.log(
        `📧 SMTP Service đã sẵn sàng: ${this.smtpHost}:${this.smtpPort} (${this.smtpSecure ? 'SSL/TLS' : 'STARTTLS'}, From: ${this.smtpFrom})`,
      );
    }
  }

  private readSmtpFromEnvFile(): Record<string, string> {
    if (process.env.JEST_WORKER_ID) return {};

    const candidates = [
      path.resolve(process.cwd(), 'backend', '.env'),
      path.resolve(process.cwd(), '.env'),
      path.resolve(__dirname, '..', '..', '..', '.env'),
      path.resolve(__dirname, '..', '..', '..', '..', 'backend', '.env'),
    ];

    for (const filePath of candidates) {
      try {
        if (!fs.existsSync(filePath)) continue;
        const content = fs.readFileSync(filePath, 'utf8');
        const parsed: Record<string, string> = {};
        for (const rawLine of content.split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!line || line.startsWith('#')) continue;
          const match = line.match(
            /^((?:SMTP|MAIL|BREVO)_[A-Z0-9_]+)\s*=\s*(.*)$/,
          );
          if (match) {
            parsed[match[1]] = this.cleanEnvValue(match[2]);
          }
        }
        if (Object.keys(parsed).length > 0) {
          return parsed;
        }
      } catch {
        // ignore unreadable paths
      }
    }

    return {};
  }

  private refreshSmtpConfig(): void {
    const fileEnv = this.readSmtpFromEnvFile();

    const getVal = (key: string): string => {
      const fromConfig = this.cleanEnvValue(
        this.configService.get<string>(key) as string | undefined,
      );
      const fromProcess = this.cleanEnvValue(process.env[key]);
      const fromFile = this.cleanEnvValue(fileEnv[key]);

      // Trong development, ưu tiên giá trị mới nhất trong file .env (tránh lỗi nest --watch giữ env cũ)
      if (!this.isProduction && fromFile) {
        return fromFile;
      }
      return fromConfig || fromProcess || fromFile;
    };

    this.mailProvider = (getVal('MAIL_PROVIDER') || 'smtp').toLowerCase();
    this.brevoApiKey = getVal('BREVO_API_KEY');
    this.mailFromEmail = getVal('MAIL_FROM_EMAIL');

    this.smtpHost = getVal('SMTP_HOST');
    const parsedPort = Number(
      getVal('SMTP_PORT') ||
        (this.configService.get<number>('SMTP_PORT') ?? 587),
    );
    this.smtpPort = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 587;

    this.smtpUser = getVal('SMTP_USER');

    const rawPass = getVal('SMTP_PASS');
    // Gmail App Password thường có dạng "xxxx xxxx xxxx xxxx" — loại bỏ khoảng trắng nếu là Gmail
    this.smtpPass = this.smtpHost.toLowerCase().includes('gmail.com')
      ? rawPass.replace(/\s+/g, '')
      : rawPass;

    const configuredFrom = getVal('SMTP_FROM');
    this.smtpFrom =
      configuredFrom ||
      (this.smtpUser ? `Planify <${this.smtpUser}>` : 'Planify <no-reply@planify.app>');

    const secureRaw = getVal('SMTP_SECURE').toLowerCase();
    this.smtpSecure = secureRaw === 'true' || this.smtpPort === 465;
  }

  private cleanEnvValue(value?: string | number | null): string {
    if (value === undefined || value === null) return '';
    return String(value).trim().replace(/^["']|["']$/g, '').trim();
  }

  private isPlaceholder(value: string): boolean {
    if (!value) return true;
    const lower = value.toLowerCase();
    return (
      lower.includes('your-email') ||
      lower.includes('your-gmail') ||
      lower.includes('your-app-password') ||
      lower.includes('your-smtp') ||
      lower === 'example@gmail.com'
    );
  }

  public isSmtpConfigured(): boolean {
    return (
      !this.isPlaceholder(this.smtpHost) &&
      !this.isPlaceholder(this.smtpUser) &&
      !this.isPlaceholder(this.smtpPass)
    );
  }

  private extractEmailAddress(fromHeader: string): string {
    const match = fromHeader.match(/<([^>]+)>/);
    return (match ? match[1] : fromHeader).trim();
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  private stripCrlf(value: string): string {
    return value.replace(/[\r\n]/g, '').trim();
  }

  private shouldVerifyTls(): boolean {
    const allowInsecure =
      (this.configService.get<string>('SMTP_ALLOW_INSECURE_TLS') ||
        process.env.SMTP_ALLOW_INSECURE_TLS) === 'true' ||
      Boolean(process.env.JEST_WORKER_ID);
    return !allowInsecure;
  }

  /**
   * Gửi mã OTP xác thực đăng ký tài khoản
   */
  async sendRegisterOtp(
    toEmail: string,
    otp: string,
    name?: string,
  ): Promise<SendMailResult> {
    const safeName = name ? this.escapeHtml(name) : '';
    const title = 'Xác thực tài khoản Planify';
    const description = `Xin chào ${safeName ? `<strong>${safeName}</strong>` : 'bạn'}, cảm ơn bạn đã đăng ký tham gia Planify! Vui lòng sử dụng mã xác thực bên dưới để hoàn tất kích hoạt tài khoản của mình:`;
    const plainText = `Xin chào ${name || 'bạn'},\n\nMã xác thực OTP đăng ký tài khoản Planify của bạn là: ${otp}\nMã có hiệu lực trong 10 phút. Không chia sẻ mã này cho bất kỳ ai.\n\nPlanify`;

    const html = this.buildOtpEmailTemplate({
      title,
      description,
      otp,
      badgeText: 'XÁC THỰC ĐĂNG KÝ',
      email: toEmail,
    });

    return this.sendOtpEmail({
      to: toEmail,
      subject: `[Planify] Mã xác thực đăng ký tài khoản: ${otp}`,
      html,
      text: plainText,
      otp,
      purpose: 'XÁC THỰC ĐĂNG KÝ',
      recipientName: name,
    });
  }

  /**
   * Gửi mã OTP khôi phục mật khẩu
   */
  async sendForgotPasswordOtp(
    toEmail: string,
    otp: string,
    name?: string,
  ): Promise<SendMailResult> {
    const safeName = name ? this.escapeHtml(name) : '';
    const title = 'Đặt lại mật khẩu Planify';
    const description = `Xin chào ${safeName ? `<strong>${safeName}</strong>` : 'bạn'}, chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản của bạn. Vui lòng nhập mã OTP bên dưới để tiến hành tạo mật khẩu mới:`;
    const plainText = `Xin chào ${name || 'bạn'},\n\nMã xác thực OTP đặt lại mật khẩu Planify của bạn là: ${otp}\nMã có hiệu lực trong 10 phút. Không chia sẻ mã này cho bất kỳ ai.\n\nPlanify`;

    const html = this.buildOtpEmailTemplate({
      title,
      description,
      otp,
      badgeText: 'ĐẶT LẠI MẬT KHẨU',
      email: toEmail,
    });

    return this.sendOtpEmail({
      to: toEmail,
      subject: `[Planify] Mã xác thực đặt lại mật khẩu: ${otp}`,
      html,
      text: plainText,
      otp,
      purpose: 'ĐẶT LẠI MẬT KHẨU',
      recipientName: name,
    });
  }

  /**
   * Gửi mail OTP qua Brevo HTTPS API hoặc SMTP socket (có fallback Dev Console khi chưa cấu hình SMTP ở môi trường dev)
   */
  private async sendOtpEmail(params: {
    to: string;
    subject: string;
    html: string;
    text?: string;
    otp: string;
    purpose: string;
    recipientName?: string;
  }): Promise<SendMailResult> {
    const { to, subject, html, text, otp, purpose, recipientName } = params;

    // Nạp lại cấu hình Mail/SMTP mới nhất (tránh lỗi sửa backend/.env mà quên restart nest --watch)
    this.refreshSmtpConfig();

    if (this.mailProvider === 'brevo') {
      if (!this.brevoApiKey || !this.mailFromEmail) {
        throw new ServiceUnavailableException(
          'Dịch vụ email chưa được cấu hình. Vui lòng liên hệ quản trị viên.',
        );
      }
      try {
        const cleanTo = this.stripCrlf(to);
        const cleanSubject = this.stripCrlf(subject);
        const response = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            'api-key': this.brevoApiKey,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            sender: { name: 'Planify', email: this.mailFromEmail },
            to: [{ email: cleanTo }],
            subject: cleanSubject,
            htmlContent: html,
            ...(text ? { textContent: text } : {}),
          }),
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) {
          this.logger.error(`Brevo từ chối email (HTTP ${response.status}).`);
          throw new Error('Email provider rejected request');
        }
        this.logger.log(`✅ Đã gửi email thành công qua Brevo tới: ${cleanTo}`);
        return {
          success: true,
          deliveryChannel: 'brevo',
          message: 'Mã xác thực OTP đã được gửi đến email của bạn',
        };
      } catch {
        this.logger.error('Không thể gửi email qua Brevo HTTPS API.');
        throw new ServiceUnavailableException(
          'Không thể gửi email xác thực lúc này. Vui lòng thử lại sau.',
        );
      }
    }

    if (this.mailProvider !== 'smtp') {
      throw new ServiceUnavailableException('Nhà cung cấp email không hợp lệ.');
    }

    if (this.isSmtpConfigured()) {
      try {
        await this.sendViaSmtpSocket({ to, subject, html, text });
        this.logger.log(`✅ Đã gửi email thành công qua SMTP tới: ${this.stripCrlf(to)}`);
        return {
          success: true,
          deliveryChannel: 'smtp',
          message: 'Mã xác thực OTP đã được gửi đến email của bạn',
        };
      } catch (err: any) {
        const errorDetail = err?.message || String(err);
        this.logger.error(
          `❌ Gửi email qua SMTP (${this.smtpHost}:${this.smtpPort}) thất bại: ${errorDetail}`,
        );

        const isAuthError =
          errorDetail.includes('535') ||
          errorDetail.includes('534') ||
          errorDetail.toLowerCase().includes('username and password not accepted');

        throw new ServiceUnavailableException(
          isAuthError
            ? 'Không thể gửi email xác thực do lỗi xác thực máy chủ email. Vui lòng thử lại sau hoặc liên hệ quản trị viên.'
            : 'Không thể gửi email xác thực vào lúc này. Vui lòng thử lại sau.',
        );
      }
    }

    if (this.isProduction) {
      throw new ServiceUnavailableException(
        'Hệ thống chưa cấu hình máy chủ gửi email (SMTP). Vui lòng liên hệ quản trị viên.',
      );
    }

    // Fallback cho môi trường Development khi chưa cấu hình SMTP
    this.printOtpToConsole({
      to,
      otp,
      purpose,
      recipientName,
    });

    return {
      success: true,
      deliveryChannel: 'console',
      message:
        'Hệ thống chưa cấu hình SMTP gửi Gmail. Mã OTP tạm thời đã được in ra terminal của Backend.',
      warning:
        'Chưa cấu hình Gmail SMTP trong backend/.env nên mã OTP chưa gửi về hộp thư Gmail. Bạn có thể xem mã OTP tại cửa sổ terminal Backend hoặc cấu hình SMTP_USER & SMTP_PASS (App Password) trong backend/.env để gửi mail thật.',
    };
  }

  /**
   * In đẹp mã OTP ra Console với khung viền ASCII hiện đại
   */
  private printOtpToConsole(info: {
    to: string;
    otp: string;
    purpose: string;
    recipientName?: string;
  }) {
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toLocaleTimeString('vi-VN');
    const border = '═'.repeat(64);
    const line = '─'.repeat(64);

    /* eslint-disable no-console */
    console.log('\n╔' + border + '╗');
    console.log('║' + '  💌 [PLANIFY DEV EMAIL SERVICE] - THÔNG BÁO MÃ OTP  '.padStart(57).padEnd(64) + '║');
    console.log('╠' + border + '╣');
    console.log(`║ Gửi tới   : ${info.to.padEnd(50)} ║`);
    if (info.recipientName) {
      console.log(`║ Tên nhận  : ${info.recipientName.padEnd(50)} ║`);
    }
    console.log(`║ Mục đích  : [${info.purpose}]`.padEnd(65) + '║');
    console.log('╟' + line + '╢');
    console.log(`║                MÃ XÁC THỰC OTP CỦA BẠN LÀ:                     ║`);
    console.log(`║                                                                ║`);
    console.log(`║                     ▶  [ ${info.otp} ]  ◀                     ║`);
    console.log(`║                                                                ║`);
    console.log('╟' + line + '╢');
    console.log(`║ Thời hạn  : 10 phút (Hết hạn lúc: ${expiresAt.padEnd(30)}) ║`);
    console.log(`║ Ghi chú   : Không chia sẻ mã này cho bất kỳ ai vì an toàn.     ║`);
    console.log('╚' + border + '╝\n');
    /* eslint-enable no-console */
  }

  private wrapBase64(input: string): string {
    const b64 = Buffer.from(input, 'utf8').toString('base64');
    return b64.match(/.{1,76}/g)?.join('\r\n') || '';
  }

  private buildMimePayload(options: SendMailOptions, envelopeFrom: string): string {
    const safeTo = this.stripCrlf(options.to);
    const safeSubject = this.stripCrlf(options.subject);
    const safeFrom = this.stripCrlf(this.smtpFrom);
    const domain = envelopeFrom.split('@')[1] || 'planify.app';
    const messageId = `<${crypto.randomUUID()}@${domain}>`;
    const encodedSubject = `=?UTF-8?B?${Buffer.from(safeSubject, 'utf8').toString('base64')}?=`;
    const dateHeader = new Date().toUTCString();

    if (options.text) {
      const boundary = `----=_Part_${crypto.randomBytes(12).toString('hex')}`;
      return [
        `Date: ${dateHeader}`,
        `Message-ID: ${messageId}`,
        `From: ${safeFrom}`,
        `To: ${safeTo}`,
        `Subject: ${encodedSubject}`,
        'MIME-Version: 1.0',
        `Content-Type: multipart/alternative; boundary="${boundary}"`,
        '',
        `--${boundary}`,
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
        '',
        this.wrapBase64(options.text),
        '',
        `--${boundary}`,
        'Content-Type: text/html; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
        '',
        this.wrapBase64(options.html),
        '',
        `--${boundary}--`,
        '.',
        '',
      ].join('\r\n');
    }

    return [
      `Date: ${dateHeader}`,
      `Message-ID: ${messageId}`,
      `From: ${safeFrom}`,
      `To: ${safeTo}`,
      `Subject: ${encodedSubject}`,
      'MIME-Version: 1.0',
      'Content-Type: text/html; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      this.wrapBase64(options.html),
      '.',
      '',
    ].join('\r\n');
  }

  /**
   * Gửi email trực tiếp qua chuẩn SMTP RFC 5321 + STARTTLS RFC 3207
   * Hỗ trợ đầy đủ cả SSL/TLS trực tiếp (port 465) và nâng cấp STARTTLS (port 587)
   */
  private sendViaSmtpSocket(options: SendMailOptions): Promise<void> {
    return new Promise((resolve, reject) => {
      const timeoutMs = 15000;
      let activeSocket: net.Socket | tls.TLSSocket;
      let settled = false;

      const finish = (err?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (activeSocket && !activeSocket.destroyed) {
          if (err) activeSocket.destroy();
          else activeSocket.end();
        }
        if (err) reject(err);
        else resolve();
      };

      const timer = setTimeout(() => {
        finish(new Error(`SMTP Connection Timeout (${this.smtpHost}:${this.smtpPort})`));
      }, timeoutMs);

      type SmtpStep =
        | 'GREETING'
        | 'EHLO_INITIAL'
        | 'STARTTLS_WAIT'
        | 'EHLO_TLS'
        | 'AUTH_USER'
        | 'AUTH_PASS'
        | 'AUTH_DONE'
        | 'MAIL_FROM'
        | 'RCPT_TO'
        | 'DATA_CMD'
        | 'DATA_BODY'
        | 'QUIT';

      let step: SmtpStep = 'GREETING';
      let isTlsUpgraded = this.smtpSecure;
      let messageAccepted = false;
      let buffer = '';
      let ehloCapabilities: string[] = [];

      const safeTo = this.stripCrlf(options.to);
      const envelopeFrom = this.stripCrlf(
        this.smtpUser.includes('@')
          ? this.smtpUser
          : this.extractEmailAddress(this.smtpFrom),
      );

      const writeLine = (cmd: string) => {
        activeSocket.write(`${cmd}\r\n`);
      };

      const handleError = (err: Error) => {
        if (messageAccepted) {
          finish();
        } else {
          finish(err);
        }
      };

      const handleClose = () => {
        if (!settled) {
          if (messageAccepted) {
            finish();
          } else {
            finish(new Error('SMTP connection closed unexpectedly before completion'));
          }
        }
      };

      const handleData = (data: Buffer) => {
        buffer += data.toString('utf8');
        const lines = buffer.split('\r\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line) continue;
          const code = parseInt(line.substring(0, 3), 10);
          if (Number.isNaN(code)) continue;

          // Thu thập danh sách khả năng mở rộng từ phản hồi đa dòng EHLO (250-...)
          if ((step === 'EHLO_INITIAL' || step === 'EHLO_TLS') && code === 250) {
            ehloCapabilities.push(line.substring(4).toUpperCase());
          }

          // Nếu là dòng trung gian của phản hồi đa dòng (dấu '-' ở vị trí 3), đợi dòng cuối cùng
          if (line.charAt(3) === '-') continue;

          if (code >= 400) {
            finish(new Error(`SMTP Error: ${line}`));
            return;
          }

          if (step === 'GREETING' && code === 220) {
            ehloCapabilities = [];
            writeLine('EHLO planify.app');
            step = 'EHLO_INITIAL';
          } else if (step === 'EHLO_INITIAL' && code === 250) {
            const supportsStartTls = ehloCapabilities.some((cap) =>
              cap.includes('STARTTLS'),
            );

            if (!isTlsUpgraded && supportsStartTls) {
              writeLine('STARTTLS');
              step = 'STARTTLS_WAIT';
            } else {
              const supportsAuth = ehloCapabilities.some((cap) =>
                cap.startsWith('AUTH'),
              );
              if (supportsAuth && this.smtpUser && this.smtpPass) {
                writeLine('AUTH LOGIN');
                step = 'AUTH_USER';
              } else {
                writeLine(`MAIL FROM:<${envelopeFrom}>`);
                step = 'MAIL_FROM';
              }
            }
          } else if (step === 'STARTTLS_WAIT' && code === 220) {
            // Nâng cấp socket TCP thuần lên TLS (RFC 3207)
            const plainSocket = activeSocket;
            plainSocket.removeListener('data', handleData);
            plainSocket.removeListener('error', handleError);
            plainSocket.removeListener('close', handleClose);
            buffer = '';

            const tlsOptions: tls.ConnectionOptions = {
              socket: plainSocket,
              host: this.smtpHost,
              rejectUnauthorized: this.shouldVerifyTls(),
            };
            if (!net.isIP(this.smtpHost)) {
              tlsOptions.servername = this.smtpHost;
            }
            const tlsSocket = tls.connect(tlsOptions, () => {
              isTlsUpgraded = true;
              ehloCapabilities = [];
              step = 'EHLO_TLS';
              writeLine('EHLO planify.app');
            });

            activeSocket = tlsSocket;
            activeSocket.on('data', handleData);
            activeSocket.on('error', handleError);
            activeSocket.on('close', handleClose);
            return;
          } else if (step === 'EHLO_TLS' && code === 250) {
            const supportsAuth = ehloCapabilities.some((cap) =>
              cap.startsWith('AUTH'),
            );
            if (supportsAuth && this.smtpUser && this.smtpPass) {
              writeLine('AUTH LOGIN');
              step = 'AUTH_USER';
            } else {
              writeLine(`MAIL FROM:<${envelopeFrom}>`);
              step = 'MAIL_FROM';
            }
          } else if (step === 'AUTH_USER' && code === 334) {
            writeLine(Buffer.from(this.smtpUser, 'utf8').toString('base64'));
            step = 'AUTH_PASS';
          } else if (step === 'AUTH_PASS' && code === 334) {
            writeLine(Buffer.from(this.smtpPass, 'utf8').toString('base64'));
            step = 'AUTH_DONE';
          } else if (step === 'AUTH_DONE' && code === 235) {
            writeLine(`MAIL FROM:<${envelopeFrom}>`);
            step = 'MAIL_FROM';
          } else if (step === 'MAIL_FROM' && code === 250) {
            writeLine(`RCPT TO:<${safeTo}>`);
            step = 'RCPT_TO';
          } else if (step === 'RCPT_TO' && code === 250) {
            writeLine('DATA');
            step = 'DATA_CMD';
          } else if (step === 'DATA_CMD' && code === 354) {
            const payload = this.buildMimePayload(options, envelopeFrom);
            activeSocket.write(payload);
            step = 'DATA_BODY';
          } else if (step === 'DATA_BODY' && code === 250) {
            messageAccepted = true;
            writeLine('QUIT');
            step = 'QUIT';
          } else if (step === 'QUIT' && code === 221) {
            finish();
            return;
          }
        }
      };

      if (this.smtpSecure) {
        const tlsOptions: tls.ConnectionOptions = {
          host: this.smtpHost,
          port: this.smtpPort,
          rejectUnauthorized: this.shouldVerifyTls(),
        };
        if (!net.isIP(this.smtpHost)) {
          tlsOptions.servername = this.smtpHost;
        }
        activeSocket = tls.connect(tlsOptions);
      } else {
        activeSocket = net.connect({
          host: this.smtpHost,
          port: this.smtpPort,
        });
      }

      activeSocket.on('data', handleData);
      activeSocket.on('error', handleError);
      activeSocket.on('close', handleClose);
    });
  }

  /**
   * Tạo HTML email thương hiệu Planify với mã màu #f28d8d
   */
  private buildOtpEmailTemplate(params: {
    title: string;
    description: string;
    otp: string;
    badgeText: string;
    email: string;
  }): string {
    const safeTitle = this.escapeHtml(params.title);
    const safeBadgeText = this.escapeHtml(params.badgeText);
    const safeOtp = this.escapeHtml(params.otp);
    const safeEmail = this.escapeHtml(params.email);
    const { description } = params;

    return `
<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeTitle}</title>
  <style>
    body {
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      background-color: #f8fafc;
      color: #334155;
      -webkit-font-smoothing: antialiased;
    }
    .container {
      max-width: 580px;
      margin: 30px auto;
      background-color: #ffffff;
      border-radius: 16px;
      overflow: hidden;
      box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.05), 0 8px 10px -6px rgba(0, 0, 0, 0.01);
      border: 1px solid #f1f5f9;
    }
    .header {
      background: linear-gradient(135deg, #f28d8d 0%, #e06b6b 100%);
      padding: 36px 24px;
      text-align: center;
      color: #ffffff;
    }
    .brand-logo {
      font-size: 28px;
      font-weight: 800;
      letter-spacing: -0.5px;
      margin: 0;
      text-shadow: 0 2px 4px rgba(0,0,0,0.1);
    }
    .brand-tagline {
      font-size: 13px;
      opacity: 0.9;
      margin-top: 6px;
      margin-bottom: 0;
    }
    .content {
      padding: 36px 32px;
    }
    .badge {
      display: inline-block;
      padding: 6px 14px;
      background-color: #fff1f2;
      color: #f28d8d;
      font-weight: 700;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      border-radius: 9999px;
      margin-bottom: 16px;
    }
    .title {
      font-size: 22px;
      font-weight: 700;
      color: #1e293b;
      margin-top: 0;
      margin-bottom: 12px;
    }
    .description {
      font-size: 15px;
      line-height: 1.6;
      color: #475569;
      margin-bottom: 28px;
    }
    .otp-box-wrapper {
      text-align: center;
      margin: 28px 0;
    }
    .otp-box {
      display: inline-block;
      background-color: #fff1f2;
      border: 2px dashed #f28d8d;
      border-radius: 12px;
      padding: 16px 32px;
      letter-spacing: 10px;
      font-size: 36px;
      font-weight: 800;
      color: #e11d48;
      font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, Courier, monospace;
      text-align: center;
    }
    .timer-notice {
      font-size: 13px;
      color: #64748b;
      margin-top: 14px;
    }
    .security-note {
      background-color: #f8fafc;
      border-left: 4px solid #f28d8d;
      padding: 14px 18px;
      border-radius: 6px;
      margin-top: 28px;
      font-size: 13px;
      line-height: 1.5;
      color: #64748b;
    }
    .footer {
      background-color: #f8fafc;
      padding: 24px;
      text-align: center;
      font-size: 12px;
      color: #94a3b8;
      border-top: 1px solid #f1f5f9;
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1 class="brand-logo">Planify</h1>
      <p class="brand-tagline">Nền tảng Quản lý Dự án & Cộng tác Thông minh</p>
    </div>
    <div class="content">
      <span class="badge">${safeBadgeText}</span>
      <h2 class="title">${safeTitle}</h2>
      <p class="description">${description}</p>
      
      <div class="otp-box-wrapper">
        <div class="otp-box">${safeOtp}</div>
        <div class="timer-notice">⏱️ Mã này có hiệu lực trong vòng <strong>10 phút</strong>.</div>
      </div>

      <div class="security-note">
        🔒 <strong>Bảo mật tài khoản:</strong> Tuyệt đối không chia sẻ mã xác thực này cho bất kỳ ai, bao gồm cả nhân viên hỗ trợ của Planify. Email này được gửi tự động tới <em>${safeEmail}</em>.
      </div>
    </div>
    <div class="footer">
      <p>© 2026 Planify Inc. Mọi quyền được bảo lưu.</p>
      <p>Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email.</p>
    </div>
  </div>
</body>
</html>
    `.trim();
  }
}


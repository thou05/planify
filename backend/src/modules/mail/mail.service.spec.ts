import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import * as tls from 'node:tls';
import { MailService } from './mail.service';

function createConfigService(values: Record<string, string | number | undefined>) {
  return {
    get: <T = any>(key: string): T | undefined => values[key] as T | undefined,
  } as unknown as ConfigService;
}

describe('MailService (SMTP STARTTLS & TLS)', () => {
  let tmpDir: string;
  let keyPem: string;
  let certPem: string;

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'planify-mail-test-'));
    const keyPath = path.join(tmpDir, 'key.pem');
    const certPath = path.join(tmpDir, 'cert.pem');
    const cnfPath = path.join(tmpDir, 'openssl.cnf');
    fs.writeFileSync(
      cnfPath,
      [
        '[req]',
        'distinguished_name = req_dn',
        'prompt = no',
        '[req_dn]',
        'CN = localhost',
      ].join('\n'),
      'utf8',
    );
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-keyout',
        keyPath,
        '-out',
        certPath,
        '-days',
        '1',
        '-nodes',
        '-config',
        cnfPath,
      ],
      { stdio: 'ignore' },
    );
    keyPem = fs.readFileSync(keyPath, 'utf8');
    certPem = fs.readFileSync(certPath, 'utf8');
  });

  afterAll(() => {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('falls back to console with warning when SMTP is not configured in dev', async () => {
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    const service = new MailService(
      createConfigService({
        NODE_ENV: 'development',
        SMTP_HOST: 'smtp.gmail.com',
        SMTP_PORT: 587,
        SMTP_USER: '',
        SMTP_PASS: '',
      }),
    );

    expect(service.isSmtpConfigured()).toBe(false);
    const res = await service.sendRegisterOtp('user@gmail.com', '123456', 'Tester');

    expect(res.success).toBe(true);
    expect(res.deliveryChannel).toBe('console');
    expect(res.warning).toBeDefined();
    logSpy.mockRestore();
  });

  it('treats placeholder SMTP values as unconfigured', () => {
    const service = new MailService(
      createConfigService({
        NODE_ENV: 'development',
        SMTP_HOST: 'smtp.gmail.com',
        SMTP_PORT: 587,
        SMTP_USER: 'your-gmail@gmail.com',
        SMTP_PASS: 'your-app-password-16-chars',
      }),
    );

    expect(service.isSmtpConfigured()).toBe(false);
  });

  it('upgrades to TLS via STARTTLS on port 587 and delivers RFC-compliant MIME email', async () => {
    const transcript: string[] = [];
    let receivedData = '';
    let upgradedToTls = false;

    const server = net.createServer((plainSocket) => {
      let currentSocket: net.Socket | tls.TLSSocket = plainSocket;
      let buf = '';
      let inData = false;
      let authStage: 'none' | 'user' | 'pass' = 'none';

      const handleLine = (line: string) => {
        if (inData) {
          if (line === '.') {
            inData = false;
            currentSocket.write('250 2.0.0 OK queued\r\n');
          } else {
            receivedData += `${line}\r\n`;
          }
          return;
        }

        transcript.push(line);
        const upper = line.toUpperCase();

        if (authStage === 'user') {
          authStage = 'pass';
          currentSocket.write('334 UGFzc3dvcmQ6\r\n');
          return;
        }
        if (authStage === 'pass') {
          authStage = 'none';
          const decodedPass = Buffer.from(line, 'base64').toString('utf8');
          if (decodedPass === 'abcdefghijklmnop') {
            currentSocket.write('235 2.7.0 Accepted\r\n');
          } else {
            currentSocket.write('535 5.7.8 Username and Password not accepted\r\n');
          }
          return;
        }

        if (upper.startsWith('EHLO')) {
          if (!upgradedToTls) {
            currentSocket.write('250-localhost at your service\r\n');
            currentSocket.write('250-STARTTLS\r\n');
            currentSocket.write('250 SMTPUTF8\r\n');
          } else {
            currentSocket.write('250-localhost at your service\r\n');
            currentSocket.write('250-AUTH LOGIN PLAIN\r\n');
            currentSocket.write('250 SMTPUTF8\r\n');
          }
        } else if (upper === 'STARTTLS') {
          currentSocket.write('220 2.0.0 Ready to start TLS\r\n');
          plainSocket.removeListener('data', onData);
          const tlsSocket = new tls.TLSSocket(plainSocket, {
            isServer: true,
            key: keyPem,
            cert: certPem,
          });
          upgradedToTls = true;
          currentSocket = tlsSocket;
          buf = '';
          tlsSocket.on('data', onData);
        } else if (upper === 'AUTH LOGIN') {
          if (!upgradedToTls) {
            currentSocket.write('530 5.7.0 Must issue a STARTTLS command first\r\n');
          } else {
            authStage = 'user';
            currentSocket.write('334 VXNlcm5hbWU6\r\n');
          }
        } else if (upper.startsWith('MAIL FROM:')) {
          currentSocket.write('250 2.1.0 OK\r\n');
        } else if (upper.startsWith('RCPT TO:')) {
          currentSocket.write('250 2.1.5 OK\r\n');
        } else if (upper === 'DATA') {
          inData = true;
          currentSocket.write('354 Go ahead\r\n');
        } else if (upper === 'QUIT') {
          currentSocket.write('221 2.0.0 Bye\r\n');
          currentSocket.end();
        }
      };

      const onData = (chunk: Buffer) => {
        buf += chunk.toString('utf8');
        const lines = buf.split('\r\n');
        buf = lines.pop() || '';
        for (const line of lines) {
          handleLine(line);
        }
      };

      plainSocket.on('data', onData);
      plainSocket.write('220 localhost ESMTP mock-gmail\r\n');
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as net.AddressInfo).port;

    try {
      const service = new MailService(
        createConfigService({
          NODE_ENV: 'development',
          SMTP_HOST: '127.0.0.1',
          SMTP_PORT: port,
          SMTP_SECURE: 'false',
          SMTP_USER: 'sender@gmail.com',
          // Pass without spaces since host is 127.0.0.1
          SMTP_PASS: 'abcdefghijklmnop',
        }),
      );

      const res = await service.sendRegisterOtp('receiver@gmail.com', '654321', 'Thang');

      expect(res.success).toBe(true);
      expect(res.deliveryChannel).toBe('smtp');
      expect(upgradedToTls).toBe(true);
      expect(transcript).toContain('STARTTLS');
      expect(transcript).toContain('AUTH LOGIN');
      expect(transcript).toContain('MAIL FROM:<sender@gmail.com>');
      expect(transcript).toContain('RCPT TO:<receiver@gmail.com>');

      // Verify RFC 5322 headers & line lengths
      expect(receivedData).toContain('Date: ');
      expect(receivedData).toContain('Message-ID: ');
      expect(receivedData).toContain('From: Planify <sender@gmail.com>');
      expect(receivedData).toContain('Content-Type: multipart/alternative;');
      const lines = receivedData.split('\r\n');
      const longestLine = Math.max(...lines.map((l) => l.length));
      expect(longestLine).toBeLessThanOrEqual(998);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('supports implicit TLS (port 465 style) and throws clear error on 535 auth failure', async () => {
    const server = tls.createServer({ key: keyPem, cert: certPem }, (socket) => {
      let buf = '';
      let authStage: 'none' | 'user' | 'pass' = 'none';

      socket.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        const lines = buf.split('\r\n');
        buf = lines.pop() || '';
        for (const line of lines) {
          const upper = line.toUpperCase();
          if (authStage === 'user') {
            authStage = 'pass';
            socket.write('334 UGFzc3dvcmQ6\r\n');
          } else if (authStage === 'pass') {
            authStage = 'none';
            socket.write('535 5.7.8 Username and Password not accepted\r\n');
          } else if (upper.startsWith('EHLO')) {
            socket.write('250-localhost\r\n250 AUTH LOGIN\r\n');
          } else if (upper === 'AUTH LOGIN') {
            authStage = 'user';
            socket.write('334 VXNlcm5hbWU6\r\n');
          }
        }
      });

      socket.write('220 localhost ESMTP tls\r\n');
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as net.AddressInfo).port;

    try {
      const service = new MailService(
        createConfigService({
          NODE_ENV: 'development',
          SMTP_HOST: '127.0.0.1',
          SMTP_PORT: port,
          SMTP_SECURE: 'true',
          SMTP_USER: 'wrong@gmail.com',
          SMTP_PASS: 'badpass',
        }),
      );

      await expect(
        service.sendRegisterOtp('receiver@gmail.com', '654321'),
      ).rejects.toThrow(ServiceUnavailableException);

      try {
        await service.sendRegisterOtp('receiver@gmail.com', '654321');
      } catch (err: any) {
        expect(err.message).not.toContain('535');
        expect(err.message).not.toContain('backend/.env');
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('escapes HTML special characters in recipient name/email and strips CRLF from headers', async () => {
    let receivedData = '';
    const transcript: string[] = [];

    const server = tls.createServer({ key: keyPem, cert: certPem }, (socket) => {
      let buf = '';
      let inData = false;
      let authStage: 'none' | 'user' | 'pass' = 'none';

      socket.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        const lines = buf.split('\r\n');
        buf = lines.pop() || '';
        for (const line of lines) {
          if (inData) {
            if (line === '.') {
              inData = false;
              socket.write('250 2.0.0 OK queued\r\n');
            } else {
              receivedData += `${line}\r\n`;
            }
            continue;
          }

          transcript.push(line);
          const upper = line.toUpperCase();
          if (authStage === 'user') {
            authStage = 'pass';
            socket.write('334 UGFzc3dvcmQ6\r\n');
          } else if (authStage === 'pass') {
            authStage = 'none';
            socket.write('235 2.7.0 Accepted\r\n');
          } else if (upper.startsWith('EHLO')) {
            socket.write('250-localhost\r\n250 AUTH LOGIN\r\n');
          } else if (upper === 'AUTH LOGIN') {
            authStage = 'user';
            socket.write('334 VXNlcm5hbWU6\r\n');
          } else if (upper.startsWith('MAIL FROM:')) {
            socket.write('250 2.1.0 OK\r\n');
          } else if (upper.startsWith('RCPT TO:')) {
            socket.write('250 2.1.5 OK\r\n');
          } else if (upper === 'DATA') {
            inData = true;
            socket.write('354 Go ahead\r\n');
          } else if (upper === 'QUIT') {
            socket.write('221 2.0.0 Bye\r\n');
            socket.end();
          }
        }
      });

      socket.write('220 localhost ESMTP tls\r\n');
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as net.AddressInfo).port;

    try {
      const service = new MailService(
        createConfigService({
          NODE_ENV: 'development',
          SMTP_HOST: '127.0.0.1',
          SMTP_PORT: port,
          SMTP_SECURE: 'true',
          SMTP_USER: 'sender@gmail.com',
          SMTP_PASS: 'abcdefghijklmnop',
        }),
      );

      const maliciousName = `<script>alert("xss")</script>&'test`;
      const injectedEmail = `victim@example.com\r\nBcc: attacker@evil.com`;

      const res = await service.sendRegisterOtp(injectedEmail, '112233', maliciousName);
      expect(res.success).toBe(true);
      expect(res.deliveryChannel).toBe('smtp');

      // Header injection must be stripped (no standalone Bcc header line)
      expect(receivedData).not.toContain('\r\nBcc:');
      expect(transcript).toContain('RCPT TO:<victim@example.comBcc: attacker@evil.com>');

      // Decode base64 HTML part from multipart/alternative payload
      const htmlPartMatch = receivedData.match(
        /Content-Type: text\/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)\r\n--/,
      );
      expect(htmlPartMatch).not.toBeNull();
      const decodedHtml = Buffer.from(
        htmlPartMatch![1].replace(/\r\n/g, ''),
        'base64',
      ).toString('utf8');

      expect(decodedHtml).not.toContain('<script>');
      expect(decodedHtml).toContain(
        '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;&amp;&#39;test',
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('resolves successfully when server closes socket after 250 DATA acceptance without sending 221', async () => {
    const server = tls.createServer({ key: keyPem, cert: certPem }, (socket) => {
      let buf = '';
      let inData = false;
      let authStage: 'none' | 'user' | 'pass' = 'none';

      socket.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        const lines = buf.split('\r\n');
        buf = lines.pop() || '';
        for (const line of lines) {
          if (inData) {
            if (line === '.') {
              inData = false;
              // Accept message with 250 then immediately close connection without waiting for/replying to QUIT
              socket.write('250 2.0.0 OK queued\r\n');
              socket.end();
            }
            continue;
          }

          const upper = line.toUpperCase();
          if (authStage === 'user') {
            authStage = 'pass';
            socket.write('334 UGFzc3dvcmQ6\r\n');
          } else if (authStage === 'pass') {
            authStage = 'none';
            socket.write('235 2.7.0 Accepted\r\n');
          } else if (upper.startsWith('EHLO')) {
            socket.write('250-localhost\r\n250 AUTH LOGIN\r\n');
          } else if (upper === 'AUTH LOGIN') {
            authStage = 'user';
            socket.write('334 VXNlcm5hbWU6\r\n');
          } else if (upper.startsWith('MAIL FROM:')) {
            socket.write('250 2.1.0 OK\r\n');
          } else if (upper.startsWith('RCPT TO:')) {
            socket.write('250 2.1.5 OK\r\n');
          } else if (upper === 'DATA') {
            inData = true;
            socket.write('354 Go ahead\r\n');
          }
        }
      });

      socket.write('220 localhost ESMTP tls\r\n');
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as net.AddressInfo).port;

    try {
      const service = new MailService(
        createConfigService({
          NODE_ENV: 'development',
          SMTP_HOST: '127.0.0.1',
          SMTP_PORT: port,
          SMTP_SECURE: 'true',
          SMTP_USER: 'sender@gmail.com',
          SMTP_PASS: 'abcdefghijklmnop',
        }),
      );

      const res = await service.sendForgotPasswordOtp(
        'receiver@gmail.com',
        '998877',
        'Early Close Tester',
      );
      expect(res.success).toBe(true);
      expect(res.deliveryChannel).toBe('smtp');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

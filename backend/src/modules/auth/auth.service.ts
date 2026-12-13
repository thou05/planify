import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { SupabaseService } from '../../integrations/supabase/supabase.service';
import { MailService } from '../mail/mail.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { GoogleAuthDto } from './dto/google-auth.dto';
import { SendRegisterOtpDto } from './dto/send-register-otp.dto';
import { VerifyRegisterOtpDto } from './dto/verify-register-otp.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';

interface GoogleJwk extends crypto.JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
  kty?: string;
}

interface VerifiedGoogleProfile {
  googleId: string;
  email: string;
  name: string;
  avatar: string | null;
}

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_VALID_ISSUERS = new Set([
  'accounts.google.com',
  'https://accounts.google.com',
]);
const DEFAULT_JWKS_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const BASE64URL_REGEX = /^[A-Za-z0-9_-]+$/;
const GOOGLE_SIGNUP_OTP_TYPE = 'GOOGLE_REGISTER';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private googleJwksCache: { keys: GoogleJwk[]; expiresAt: number } | null = null;

  constructor(
    private readonly supabase: SupabaseService,
    private readonly jwtService: JwtService,
    private readonly mailService: MailService,
    private readonly configService: ConfigService,
  ) {}

  async register(dto: RegisterDto) {
    const normalizedEmail = dto.email.toLowerCase().trim();

    const { data: existingUser } = await this.supabase
      .from('users')
      .select('id')
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (existingUser) {
      throw new ConflictException('Email này đã được sử dụng');
    }

    const saltRounds = 10;
    const passwordHash = await bcrypt.hash(dto.password, saltRounds);

    const { data: user, error } = await this.supabase
      .from('users')
      .insert({
        name: dto.name.trim(),
        email: normalizedEmail,
        password_hash: passwordHash,
        status: 'ACTIVE',
      })
      .select('id, name, email, avatar, status, created_at')
      .single();

    if (error || !user) {
      throw new BadRequestException(error?.message || 'Không thể tạo người dùng');
    }

    const accessToken = this.jwtService.sign({
      sub: user.id,
      email: user.email,
    });

    return {
      user: {
        ...user,
        has_password: true,
      },
      accessToken,
    };
  }

  async login(dto: LoginDto) {
    const normalizedEmail = dto.email.toLowerCase().trim();

    const { data: user, error } = await this.supabase
      .from('users')
      .select('id, name, email, password_hash, avatar, status, created_at')
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (error || !user || !user.password_hash) {
      throw new UnauthorizedException('Email hoặc mật khẩu không chính xác');
    }

    if (user.status === 'LOCKED') {
      throw new UnauthorizedException('Tài khoản của bạn đã bị khóa');
    }

    const isPasswordValid = await bcrypt.compare(dto.password, user.password_hash);
    if (!isPasswordValid) {
      throw new UnauthorizedException('Email hoặc mật khẩu không chính xác');
    }

    const accessToken = this.jwtService.sign({
      sub: user.id,
      email: user.email,
    });

    const safeUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      avatar: user.avatar,
      status: user.status,
      created_at: user.created_at,
      has_password: Boolean(user.password_hash),
    };

    return {
      user: safeUser,
      accessToken,
    };
  }

  async getMe(userId: string) {
    let user: any = null;
    const { data, error } = await this.supabase
      .from('users')
      .select('id, name, email, avatar, status, created_at, google_id, password_hash, cover_image, phone, job_title, department, location, website, social_links, work_status, bio, timezone, language')
      .eq('id', userId)
      .maybeSingle();

    if (error || !data) {
      const fallback = await this.supabase
        .from('users')
        .select('id, name, email, avatar, status, created_at, password_hash')
        .eq('id', userId)
        .maybeSingle();
      user = fallback.data;
    } else {
      user = data;
    }

    if (!user) {
      throw new NotFoundException('Không tìm thấy người dùng');
    }

    const { password_hash, ...safeUser } = user;
    const has_password = Boolean(password_hash);

    return {
      ...safeUser,
      has_password,
    };
  }

  private async fetchGoogleJwks(forceRefresh = false): Promise<GoogleJwk[]> {
    if (
      !forceRefresh &&
      this.googleJwksCache &&
      Date.now() < this.googleJwksCache.expiresAt
    ) {
      return this.googleJwksCache.keys;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);

    try {
      const response = await fetch(GOOGLE_JWKS_URL, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`Google JWKS HTTP ${response.status}`);
      }

      const body = (await response.json()) as { keys?: GoogleJwk[] };
      if (!body || !Array.isArray(body.keys) || body.keys.length === 0) {
        throw new Error('Google JWKS response did not contain valid keys');
      }

      let ttlMs = DEFAULT_JWKS_CACHE_TTL_MS;
      const cacheControl = response.headers.get('cache-control');
      if (cacheControl) {
        const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
        if (maxAgeMatch) {
          const parsedSeconds = Number.parseInt(maxAgeMatch[1], 10);
          if (Number.isFinite(parsedSeconds) && parsedSeconds > 0) {
            ttlMs = parsedSeconds * 1000;
          }
        }
      }

      this.googleJwksCache = {
        keys: body.keys,
        expiresAt: Date.now() + ttlMs,
      };

      return body.keys;
    } finally {
      clearTimeout(timeout);
    }
  }

  private async verifyGoogleIdToken(credential: string): Promise<VerifiedGoogleProfile> {
    const invalidTokenError = () =>
      new UnauthorizedException('Google ID token không hợp lệ hoặc đã hết hạn');

    if (typeof credential !== 'string' || !credential.trim()) {
      throw invalidTokenError();
    }

    const parts = credential.trim().split('.');
    if (
      parts.length !== 3 ||
      !BASE64URL_REGEX.test(parts[0]) ||
      !BASE64URL_REGEX.test(parts[1]) ||
      !BASE64URL_REGEX.test(parts[2])
    ) {
      throw invalidTokenError();
    }

    let header: Record<string, unknown>;
    let payload: Record<string, unknown>;
    try {
      header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
      payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    } catch {
      throw invalidTokenError();
    }

    if (
      !header ||
      typeof header !== 'object' ||
      header.alg !== 'RS256' ||
      typeof header.kid !== 'string' ||
      !header.kid.trim()
    ) {
      throw invalidTokenError();
    }

    let jwk: GoogleJwk | undefined;
    try {
      let keys = await this.fetchGoogleJwks(false);
      jwk = keys.find((k) => k.kid === header.kid);
      if (!jwk) {
        keys = await this.fetchGoogleJwks(true);
        jwk = keys.find((k) => k.kid === header.kid);
      }
    } catch (err: any) {
      this.logger.error(`Không thể tải Google JWKS: ${err?.message || String(err)}`);
      throw invalidTokenError();
    }

    if (!jwk) {
      throw invalidTokenError();
    }

    let isSignatureValid = false;
    try {
      const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
      const signingInput = `${parts[0]}.${parts[1]}`;
      const signature = Buffer.from(parts[2], 'base64url');
      isSignatureValid = crypto.verify(
        'RSA-SHA256',
        Buffer.from(signingInput, 'utf8'),
        publicKey,
        signature,
      );
    } catch {
      throw invalidTokenError();
    }

    if (!isSignatureValid) {
      throw invalidTokenError();
    }

    if (!payload || typeof payload !== 'object') {
      throw invalidTokenError();
    }

    if (typeof payload.iss !== 'string' || !GOOGLE_VALID_ISSUERS.has(payload.iss)) {
      throw invalidTokenError();
    }

    const nowInSeconds = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp <= nowInSeconds) {
      throw invalidTokenError();
    }

    const isProduction =
      (this.configService.get<string>('NODE_ENV') || process.env.NODE_ENV) === 'production';
    const primaryGoogleClientId = (
      this.configService.get<string>('GOOGLE_CLIENT_ID') ||
      process.env.GOOGLE_CLIENT_ID ||
      ''
    ).trim();
    const fallbackGoogleClientId = (
      this.configService.get<string>('NEXT_PUBLIC_GOOGLE_CLIENT_ID') ||
      process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ||
      ''
    ).trim();

    if (isProduction && !primaryGoogleClientId) {
      this.logger.error('GOOGLE_CLIENT_ID chưa được cấu hình trong môi trường production');
      throw invalidTokenError();
    }

    const configuredClientId = primaryGoogleClientId || fallbackGoogleClientId;
    if (configuredClientId) {
      const allowedAudiences = configuredClientId
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean);
      if (typeof payload.aud !== 'string' || !allowedAudiences.includes(payload.aud)) {
        throw invalidTokenError();
      }
    }

    if (
      payload.email_verified !== true ||
      typeof payload.email !== 'string' ||
      !payload.email.trim() ||
      typeof payload.sub !== 'string' ||
      !payload.sub.trim()
    ) {
      throw invalidTokenError();
    }

    return {
      googleId: payload.sub.trim(),
      email: payload.email.toLowerCase().trim(),
      name: typeof payload.name === 'string' ? payload.name.trim() : '',
      avatar: typeof payload.picture === 'string' && payload.picture.trim() ? payload.picture.trim() : null,
    };
  }

  /**
   * Đăng nhập / Đăng ký nhanh bằng Google OAuth Token
   */
  async googleAuth(dto: GoogleAuthDto) {
    const { googleId, email, name, avatar } = await this.verifyGoogleIdToken(
      dto.credential,
    );

    // 1. Tìm kiếm user theo google_id
    let existingUser: any = null;
    try {
      const { data } = await this.supabase
        .from('users')
        .select('id, name, email, avatar, status, created_at, google_id, password_hash')
        .eq('google_id', googleId)
        .maybeSingle();
      existingUser = data;
    } catch {
      existingUser = null;
    }

    // 2. Nếu chưa tìm thấy theo google_id, tìm theo email
    if (!existingUser) {
      const { data, error } = await this.supabase
        .from('users')
        .select('id, name, email, avatar, status, created_at, google_id, password_hash')
        .eq('email', email)
        .maybeSingle();
      if (error) throw new BadRequestException('Không thể kiểm tra tài khoản. Vui lòng thử lại.');
      existingUser = data;

      if (existingUser && existingUser.status === 'LOCKED') {
        throw new UnauthorizedException('Tài khoản của bạn đã bị khóa');
      }

      if (existingUser && dto.otp) {
        throw new ConflictException('Email này đã được đăng ký. Vui lòng đăng nhập lại.');
      }

      // Nếu user đã tồn tại bằng email này nhưng chưa liên kết google_id, hãy cập nhật liên kết
      if (existingUser && !existingUser.google_id) {
        try {
          await this.supabase
            .from('users')
            .update({
              google_id: googleId,
              avatar: existingUser.avatar || avatar,
            })
            .eq('id', existingUser.id);
        } catch {
          // ignore if column doesn't exist
        }
      }
    }

    let userToReturn = existingUser;

    // 3. Chỉ tạo tài khoản mới sau khi xác minh mã đã gửi tới email từ Google.
    if (!userToReturn) {
      if (!dto.otp) {
        return this.sendGoogleSignupOtp(email, name);
      }
      await this.verifyGoogleSignupOtp(email, dto.otp);

      const fallbackName = name || email.split('@')[0];
      const { data: newUser, error } = await this.supabase
        .from('users')
        .insert({
          name: fallbackName,
          email,
          avatar,
          google_id: googleId,
          password_hash: null,
          status: 'ACTIVE',
        })
        .select('id, name, email, avatar, status, created_at, google_id, password_hash')
        .maybeSingle();

      if (error?.code === '23505') {
        throw new ConflictException('Tài khoản đã được tạo. Vui lòng đăng nhập lại.');
      }

      if (error || !newUser) {
        throw new BadRequestException('Không thể tạo tài khoản từ Google. Vui lòng thử lại.');
      }
      userToReturn = newUser;
    }

    if (userToReturn.status === 'LOCKED') {
      throw new UnauthorizedException('Tài khoản của bạn đã bị khóa');
    }

    const accessToken = this.jwtService.sign({
      sub: userToReturn.id,
      email: userToReturn.email,
    });

    return {
      user: {
        id: userToReturn.id,
        name: userToReturn.name,
        email: userToReturn.email,
        avatar: userToReturn.avatar,
        status: userToReturn.status,
        created_at: userToReturn.created_at,
        google_id: userToReturn.google_id ?? googleId ?? null,
        has_password: Boolean(userToReturn.password_hash),
      },
      accessToken,
    };
  }

  private async sendGoogleSignupOtp(email: string, name: string) {
    const { data: current, error: lookupError } = await this.supabase
      .from('auth_otps')
      .select('id, created_at')
      .eq('email', email)
      .eq('type', GOOGLE_SIGNUP_OTP_TYPE)
      .maybeSingle();

    const sendError = 'Không thể tạo mã xác thực. Vui lòng thử lại sau.';
    const cooldownError = 'Vui lòng đợi 60 giây trước khi gửi lại mã.';
    if (lookupError) throw new BadRequestException(sendError);

    const now = Date.now();
    if (current && now - Date.parse(current.created_at) < 60_000) {
      throw new BadRequestException(cooldownError);
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    const challenge = {
      email,
      type: GOOGLE_SIGNUP_OTP_TYPE,
      otp_code: otp,
      attempts: 0,
      is_used: false,
      created_at: new Date(now).toISOString(),
      expires_at: new Date(now + 10 * 60_000).toISOString(),
    };

    const otps = this.supabase.from('auth_otps');
    const write = current
      ? otps.update(challenge).eq('id', current.id).eq('created_at', current.created_at)
      : otps.insert(challenge);
    const { data: saved, error } = await write.select('id').maybeSingle();

    if (error?.code === '23505' || (!error && !saved)) {
      throw new BadRequestException(cooldownError);
    }
    if (error || !saved) throw new BadRequestException(sendError);

    try {
      const { warning } = await this.mailService.sendRegisterOtp(email, otp, name);
      return { requiresOtp: true as const, email, warning };
    } catch (error) {
      await this.supabase.from('auth_otps').delete()
        .eq('id', saved.id).eq('created_at', challenge.created_at);
      throw error;
    }
  }

  private async verifyGoogleSignupOtp(email: string, otp: string) {
    const { data: challenge, error } = await this.supabase
      .from('auth_otps')
      .select('id, created_at, expires_at, attempts')
      .eq('email', email)
      .eq('type', GOOGLE_SIGNUP_OTP_TYPE)
      .eq('is_used', false)
      .maybeSingle();

    const unavailable = 'Mã xác thực không còn hiệu lực. Vui lòng yêu cầu mã mới.';
    if (error || !challenge || Date.parse(challenge.expires_at) <= Date.now()) {
      throw new BadRequestException(unavailable);
    }
    if (challenge.attempts >= 5) {
      throw new BadRequestException('Bạn đã nhập sai quá số lần cho phép. Vui lòng yêu cầu mã mới.');
    }

    // Claim an attempt before testing the code so concurrent requests share the same limit.
    const { data: attempt } = await this.supabase
      .from('auth_otps')
      .update({ attempts: challenge.attempts + 1 })
      .eq('id', challenge.id)
      .eq('created_at', challenge.created_at)
      .eq('is_used', false)
      .eq('attempts', challenge.attempts)
      .gt('expires_at', new Date().toISOString())
      .select('otp_code')
      .maybeSingle();

    if (!attempt) throw new BadRequestException('Không thể kiểm tra mã. Vui lòng thử lại.');
    if (attempt.otp_code !== otp) throw new BadRequestException('Mã OTP không chính xác');

    const { data: consumed } = await this.supabase
      .from('auth_otps')
      .update({ is_used: true })
      .eq('id', challenge.id)
      .eq('created_at', challenge.created_at)
      .eq('is_used', false)
      .gt('expires_at', new Date().toISOString())
      .select('id')
      .maybeSingle();

    if (!consumed) throw new BadRequestException(unavailable);
  }

  /**
   * Gửi mã OTP xác thực đăng ký tài khoản
   */
  async sendRegisterOtp(dto: SendRegisterOtpDto) {
    const normalizedEmail = dto.email.toLowerCase().trim();

    // Kiểm tra email không được trùng với tài khoản đã tồn tại
    const { data: existingUser } = await this.supabase
      .from('users')
      .select('id')
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (existingUser) {
      throw new ConflictException('Email này đã được sử dụng');
    }

    // Sinh mã OTP 6 số bằng bộ sinh ngẫu nhiên an toàn (Crypto Secure PRNG)
    const otp = crypto.randomInt(100000, 1000000).toString();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    // Vô hiệu hóa các OTP cũ của email này
    try {
      await this.supabase
        .from('auth_otps')
        .update({ is_used: true })
        .eq('email', normalizedEmail)
        .eq('type', 'REGISTER')
        .eq('is_used', false);
    } catch {
      // ignore
    }

    // Lưu vào bảng auth_otps
    const { data: insertedOtp, error: otpError } = await this.supabase
      .from('auth_otps')
      .insert({
        email: normalizedEmail,
        otp_code: otp,
        type: 'REGISTER',
        attempts: 0,
        is_used: false,
        expires_at: expiresAt,
      })
      .select('id')
      .single();

    if (otpError) {
      throw new BadRequestException('Không thể tạo mã xác thực. Vui lòng thử lại sau.');
    }

    // Gửi email chứa OTP
    try {
      const mailResult = await this.mailService.sendRegisterOtp(
        normalizedEmail,
        otp,
        dto.name,
      );

      return {
        message: mailResult.message,
        email: normalizedEmail,
        deliveryChannel: mailResult.deliveryChannel,
        ...(mailResult.warning ? { warning: mailResult.warning } : {}),
      };
    } catch (err) {
      if (insertedOtp?.id) {
        await this.supabase
          .from('auth_otps')
          .update({ is_used: true })
          .eq('id', insertedOtp.id);
      }
      throw err;
    }
  }

  /**
   * Xác thực mã OTP và hoàn tất đăng ký tài khoản
   */
  async verifyRegisterOtp(dto: VerifyRegisterOtpDto) {
    const normalizedEmail = dto.email.toLowerCase().trim();

    // Tìm bản ghi OTP khả dụng
    const { data: otpRecord } = await this.supabase
      .from('auth_otps')
      .select('*')
      .eq('email', normalizedEmail)
      .eq('type', 'REGISTER')
      .eq('is_used', false)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!otpRecord) {
      throw new BadRequestException('Mã xác thực không tồn tại hoặc đã được sử dụng');
    }

    if (new Date() > new Date(otpRecord.expires_at)) {
      throw new BadRequestException('Mã xác thực đã hết hạn. Vui lòng yêu cầu mã mới.');
    }

    if (otpRecord.attempts >= 5) {
      await this.supabase.from('auth_otps').update({ is_used: true }).eq('id', otpRecord.id);
      throw new BadRequestException('Bạn đã nhập sai quá số lần cho phép. Vui lòng yêu cầu mã mới.');
    }

    if (otpRecord.otp_code !== dto.otp.trim()) {
      await this.supabase
        .from('auth_otps')
        .update({ attempts: (otpRecord.attempts || 0) + 1 })
        .eq('id', otpRecord.id);
      throw new BadRequestException('Mã OTP không chính xác');
    }

    // Đánh dấu OTP đã dùng bằng câu lệnh nguyên tử
    const { data: consumedOtp } = await this.supabase
      .from('auth_otps')
      .update({ is_used: true })
      .eq('id', otpRecord.id)
      .eq('is_used', false)
      .select('id')
      .maybeSingle();

    if (!consumedOtp) {
      throw new BadRequestException('Mã xác thực đã được sử dụng hoặc hết hạn');
    }

    // Kiểm tra tránh race condition nếu tài khoản vừa được tạo
    const { data: existingUser } = await this.supabase
      .from('users')
      .select('id')
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (existingUser) {
      throw new ConflictException('Email này đã được sử dụng');
    }

    const saltRounds = 10;
    const passwordHash = await bcrypt.hash(dto.password, saltRounds);

    const { data: user, error: createError } = await this.supabase
      .from('users')
      .insert({
        name: dto.name.trim(),
        email: normalizedEmail,
        password_hash: passwordHash,
        status: 'ACTIVE',
      })
      .select('id, name, email, avatar, status, created_at')
      .single();

    if (createError || !user) {
      throw new BadRequestException(createError?.message || 'Không thể tạo người dùng mới');
    }

    const accessToken = this.jwtService.sign({
      sub: user.id,
      email: user.email,
    });

    return {
      user: {
        ...user,
        has_password: true,
      },
      accessToken,
      message: 'Đăng ký tài khoản thành công',
    };
  }

  /**
   * Yêu cầu mã OTP khôi phục mật khẩu
   */
  async forgotPassword(dto: ForgotPasswordDto) {
    const normalizedEmail = dto.email.toLowerCase().trim();

    const { data: user } = await this.supabase
      .from('users')
      .select('id, name, email, status')
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (!user) {
      throw new NotFoundException('Không tìm thấy tài khoản với email này');
    }

    if (user.status === 'LOCKED') {
      throw new UnauthorizedException('Tài khoản của bạn đã bị khóa');
    }

    // Vô hiệu hóa OTP cũ
    try {
      await this.supabase
        .from('auth_otps')
        .update({ is_used: true })
        .eq('email', normalizedEmail)
        .eq('type', 'FORGOT_PASSWORD')
        .eq('is_used', false);
    } catch {
      // ignore
    }

    // Sinh OTP mới bằng bộ sinh ngẫu nhiên an toàn (Crypto Secure PRNG)
    const otp = crypto.randomInt(100000, 1000000).toString();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    const { data: insertedOtp, error: otpError } = await this.supabase
      .from('auth_otps')
      .insert({
        email: normalizedEmail,
        otp_code: otp,
        type: 'FORGOT_PASSWORD',
        attempts: 0,
        is_used: false,
        expires_at: expiresAt,
      })
      .select('id')
      .single();

    if (otpError) {
      throw new BadRequestException('Không thể tạo mã xác thực. Vui lòng thử lại sau.');
    }

    try {
      const mailResult = await this.mailService.sendForgotPasswordOtp(
        normalizedEmail,
        otp,
        user.name,
      );

      return {
        message: mailResult.message,
        email: normalizedEmail,
        deliveryChannel: mailResult.deliveryChannel,
        ...(mailResult.warning ? { warning: mailResult.warning } : {}),
      };
    } catch (err) {
      if (insertedOtp?.id) {
        await this.supabase
          .from('auth_otps')
          .update({ is_used: true })
          .eq('id', insertedOtp.id);
      }
      throw err;
    }
  }

  /**
   * Xác thực mã OTP và đặt lại mật khẩu mới
   */
  async resetPassword(dto: ResetPasswordDto) {
    const normalizedEmail = dto.email.toLowerCase().trim();

    const { data: existingUser } = await this.supabase
      .from('users')
      .select('id, status')
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (!existingUser) {
      throw new NotFoundException('Không tìm thấy tài khoản với email này');
    }

    if (existingUser.status === 'LOCKED') {
      throw new UnauthorizedException('Tài khoản của bạn đã bị khóa');
    }

    const { data: otpRecord } = await this.supabase
      .from('auth_otps')
      .select('*')
      .eq('email', normalizedEmail)
      .eq('type', 'FORGOT_PASSWORD')
      .eq('is_used', false)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!otpRecord) {
      throw new BadRequestException('Mã xác thực không tồn tại hoặc đã được sử dụng');
    }

    if (new Date() > new Date(otpRecord.expires_at)) {
      throw new BadRequestException('Mã xác thực đã hết hạn. Vui lòng yêu cầu mã mới.');
    }

    if (otpRecord.attempts >= 5) {
      await this.supabase.from('auth_otps').update({ is_used: true }).eq('id', otpRecord.id);
      throw new BadRequestException('Bạn đã nhập sai quá số lần cho phép. Vui lòng yêu cầu mã mới.');
    }

    if (otpRecord.otp_code !== dto.otp.trim()) {
      await this.supabase
        .from('auth_otps')
        .update({ attempts: (otpRecord.attempts || 0) + 1 })
        .eq('id', otpRecord.id);
      throw new BadRequestException('Mã OTP không chính xác');
    }

    // Đánh dấu OTP đã dùng bằng câu lệnh nguyên tử
    const { data: consumedOtp } = await this.supabase
      .from('auth_otps')
      .update({ is_used: true })
      .eq('id', otpRecord.id)
      .eq('is_used', false)
      .select('id')
      .maybeSingle();

    if (!consumedOtp) {
      throw new BadRequestException('Mã xác thực đã được sử dụng hoặc hết hạn');
    }

    // Hash mật khẩu mới
    const saltRounds = 10;
    const passwordHash = await bcrypt.hash(dto.newPassword, saltRounds);

    const { data: user, error: updateError } = await this.supabase
      .from('users')
      .update({ password_hash: passwordHash })
      .eq('email', normalizedEmail)
      .select('id, name, email, avatar, status, created_at')
      .single();

    if (updateError || !user) {
      throw new BadRequestException('Không thể cập nhật mật khẩu');
    }

    if (user.status === 'LOCKED') {
      throw new UnauthorizedException('Tài khoản của bạn đã bị khóa');
    }

    const accessToken = this.jwtService.sign({
      sub: user.id,
      email: user.email,
    });

    return {
      user: {
        ...user,
        has_password: true,
      },
      accessToken,
      message: 'Đổi mật khẩu thành công',
    };
  }
}

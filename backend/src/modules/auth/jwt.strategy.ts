import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { SupabaseService } from '../../integrations/supabase/supabase.service';

export interface JwtPayload {
  sub: string;
  email: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly configService: ConfigService,
    private readonly supabase: SupabaseService,
  ) {
    const isProduction =
      (configService.get<string>('NODE_ENV') || process.env.NODE_ENV) === 'production';
    const configuredSecret = (
      configService.get<string>('JWT_SECRET') ||
      process.env.JWT_SECRET ||
      ''
    ).trim();

    if (isProduction && configuredSecret.length < 16) {
      throw new Error(
        'JWT_SECRET must be configured and at least 16 characters long in production',
      );
    }

    const secretOrKey =
      configuredSecret || 'planify_super_secret_jwt_key_2026_modern_kanban';

    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey,
    });
  }

  async validate(payload: JwtPayload) {
    const { data: user, error } = await this.supabase
      .from('users')
      .select('id, email, name, avatar, status')
      .eq('id', payload.sub)
      .maybeSingle();

    if (!user || user.status === 'LOCKED') {
      throw new UnauthorizedException('Tài khoản không hợp lệ hoặc đã bị khóa');
    }

    return user;
  }
}

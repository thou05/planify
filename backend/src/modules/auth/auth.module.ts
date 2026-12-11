import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtStrategy } from './jwt.strategy';
import { MailModule } from '../mail/mail.module';

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => {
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

        const secret =
          configuredSecret || 'planify_super_secret_jwt_key_2026_modern_kanban';

        return {
          secret,
          signOptions: {
            expiresIn: (configService.get<string>('JWT_EXPIRATION') || '7d') as any,
          },
        };
      },
      inject: [ConfigService],
    }),
    MailModule,
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy],
  exports: [AuthService, JwtModule, PassportModule],
})
export class AuthModule {}

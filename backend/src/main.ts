import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule);

  // Global API Prefix
  app.setGlobalPrefix('api/v1');

  // CORS
  const configuredOrigins = (process.env.CORS_ORIGIN || 'http://localhost:3000')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  const allowedOriginSuffixes = (process.env.CORS_ALLOWED_SUFFIXES || '')
    .split(',')
    .map((suffix) => suffix.trim().toLowerCase())
    .filter(Boolean);

  app.enableCors({
    origin: (origin, callback) => {
      // Cho phép requests không có origin (curl, postman, mobile apps, uptime bots)
      if (!origin) return callback(null, true);

      const normalizedOrigin = origin.trim().replace(/\/+$/, '');

      // Nếu chứa dấu '*' hoặc origin có trong danh sách cho phép
      if (
        configuredOrigins.includes('*') ||
        configuredOrigins.includes(normalizedOrigin)
      ) {
        return callback(null, true);
      }

      // Cho phép domain Vercel chính thức & preview của dự án Planify, hoặc suffix qua CORS_ALLOWED_SUFFIXES
      try {
        const parsedUrl = new URL(normalizedOrigin);
        const hostname = parsedUrl.hostname.toLowerCase();
        if (
          hostname === 'planify-ebon.vercel.app' ||
          /^planify(?:-[a-z0-9-]+)?\.vercel\.app$/.test(hostname)
        ) {
          return callback(null, true);
        }
        if (allowedOriginSuffixes.length > 0) {
          const matchesSuffix = allowedOriginSuffixes.some((suffix) => {
            const normalized = suffix.startsWith('.') ? suffix : `.${suffix}`;
            return hostname.endsWith(normalized);
          });
          if (matchesSuffix) {
            return callback(null, true);
          }
        }
      } catch {
        // Invalid origin URL -> reject
      }

      return callback(new Error(`Origin ${origin} not allowed by CORS`), false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept'],
  });

  // Global Validation Pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  // Global Interceptor & Filter
  app.useGlobalInterceptors(new TransformInterceptor());
  app.useGlobalFilters(new HttpExceptionFilter());

  // Swagger Documentation
  const config = new DocumentBuilder()
    .setTitle('Planify API')
    .setDescription('Tài liệu REST API cho nền tảng quản lý công việc Planify')
    .setVersion('1.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document, {
    customSiteTitle: 'Planify API Docs',
  });

  const port = process.env.PORT || 4000;
  await app.listen(port, '0.0.0.0');
  logger.log(`🚀 Planify Backend server running on: http://0.0.0.0:${port}/api/v1`);
  logger.log(`📚 Swagger documentation available at: http://localhost:${port}/api/docs`);
}

// Planify Server Bootstrap
bootstrap();

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class GoogleAuthDto {
  @ApiProperty({
    description: 'Google ID token credential (JWT) nhận được từ Google OAuth SDK',
    example: 'eyJhbGciOiJSUzI1NiIsImtpZCI6Ij...',
  })
  @IsString()
  @IsNotEmpty({ message: 'Google credential không được để trống' })
  credential: string;

  @ApiPropertyOptional({
    description: 'Deprecated: bị bỏ qua ở server, thông tin email chỉ đọc từ Google ID token đã xác thực',
    example: 'user@gmail.com',
  })
  @IsOptional()
  @IsString()
  email?: string;

  @ApiPropertyOptional({
    description: 'Deprecated: bị bỏ qua ở server, thông tin tên chỉ đọc từ Google ID token đã xác thực',
    example: 'Nguyễn Văn A',
  })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({
    description: 'Deprecated: bị bỏ qua ở server, ảnh đại diện chỉ đọc từ Google ID token đã xác thực',
    example: 'https://lh3.googleusercontent.com/a/...',
  })
  @IsOptional()
  @IsString()
  avatar?: string;
}


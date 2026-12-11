import { IsEnum, IsOptional } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class ConvertGuestDto {
  @ApiPropertyOptional({
    description: 'Vai trò khi chuyển đổi khách thành thành viên chính thức',
    enum: ['ADMIN', 'MEMBER'],
    default: 'MEMBER',
    example: 'MEMBER',
  })
  @IsOptional()
  @IsEnum(['ADMIN', 'MEMBER'], {
    message: 'Vai trò chỉ có thể là ADMIN hoặc MEMBER',
  })
  role?: 'ADMIN' | 'MEMBER';
}

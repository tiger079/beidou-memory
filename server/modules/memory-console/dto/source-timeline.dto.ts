import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class SourceTimelineQueryDto {
  @IsString()
  @IsNotEmpty()
  bankId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  source!: string;

  @IsOptional()
  @IsString()
  limit?: string;
}

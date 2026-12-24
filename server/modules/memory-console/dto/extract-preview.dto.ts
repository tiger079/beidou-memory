import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import type { ExtractPreviewReq } from '@shared/api.interface';

export class ExtractPreviewDto implements ExtractPreviewReq {
  @IsString()
  @IsNotEmpty()
  bankId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(20000)
  content!: string;
}

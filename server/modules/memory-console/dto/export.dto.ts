import { Transform } from 'class-transformer';
import { IsArray, IsIn, IsOptional, IsString, IsUUID } from 'class-validator';
import { BANK_EXPORT_SECTIONS } from '@shared/api.interface';

export class BankExportQueryDto {
  @IsUUID()
  bankId!: string;

  @IsOptional()
  @Transform(({ value }) => (Array.isArray(value) ? value : [value]))
  @IsArray()
  @IsString({ each: true })
  @IsIn(BANK_EXPORT_SECTIONS, { each: true })
  sections?: string[];
}

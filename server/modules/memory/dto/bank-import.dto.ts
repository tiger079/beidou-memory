import { Type } from 'class-transformer';
import {
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import type { BankExportResponse, BankImportReq } from '@shared/api.interface';

export class BankImportDto implements BankImportReq {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;

  @IsObject()
  @Type(() => Object)
  data!: BankExportResponse;
}

import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  CANVAS_PATCH_ACTIONS,
  LEDGER_PATCH_MODES,
} from '@shared/api.interface';

export class CanvasBankQueryDto {
  @IsUUID()
  bankId!: string;
}

export class CanvasHistoryQueryDto {
  @IsUUID()
  bankId!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number;
}

export class CanvasPatchDto {
  @IsUUID()
  bankId!: string;

  @IsIn(CANVAS_PATCH_ACTIONS)
  action!: 'promote' | 'rewrite' | 'evict';

  @IsOptional()
  @IsString()
  @MaxLength(255)
  heading?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  oldText?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  newText?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  sourceRef?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  leavePointer?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  operationId?: string;
}

export class CanvasRollbackDto {
  @IsUUID()
  bankId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  revision!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class LedgerGetQueryDto {
  @IsUUID()
  bankId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  windowKey?: string;
}

export class LedgerHistoryQueryDto {
  @IsUUID()
  bankId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  windowKey?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number;
}

export class LedgerPatchDto {
  @IsUUID()
  bankId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  windowKey?: string;

  @IsIn(LEDGER_PATCH_MODES)
  mode!: 'set' | 'append' | 'replace';

  @IsOptional()
  @IsString()
  @MaxLength(255)
  section?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  oldText?: string;

  @IsString()
  @MaxLength(8000)
  newText!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  summary?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  reason?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  expectedVersion?: number;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  commandId?: string;
}

export class LedgerRollbackDto {
  @IsUUID()
  bankId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  windowKey?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  revision!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

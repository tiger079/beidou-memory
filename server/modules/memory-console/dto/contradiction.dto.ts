import { Transform, Type } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID } from 'class-validator';
import {
  CONTRADICTION_ACTIONS,
  CONTRADICTION_PAIR_STATUSES,
} from '@shared/api.interface';

export class ContradictionListQueryDto {
  @IsUUID()
  bankId!: string;

  @IsOptional()
  @Transform(({ obj, key, value }) => (obj[key] === '' ? undefined : value))
  @IsString()
  @IsIn(CONTRADICTION_PAIR_STATUSES)
  status?: 'pending' | 'keep_a' | 'keep_b' | 'dismissed';

  @IsOptional()
  @Type(() => Number)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  pageSize?: number;
}

export class ContradictionResolveDto {
  @IsUUID()
  bankId!: string;

  @IsString()
  @IsIn(CONTRADICTION_ACTIONS)
  action!: 'keep_a' | 'keep_b' | 'dismiss';
}

export class ContradictionScanDto {
  @IsUUID()
  bankId!: string;
}

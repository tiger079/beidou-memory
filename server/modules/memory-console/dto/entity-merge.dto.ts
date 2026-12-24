import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { ENTITY_MERGE_DECISION_STATUSES } from '@shared/api.interface';
import type {
  EntityMergeCluster,
  EntityMergeDismissReq,
  EntityMergeReq,
} from '@shared/api.interface';

export class EntityMergeClusterDto implements EntityMergeCluster {
  @IsString()
  canonical!: string;

  @IsArray()
  @IsString({ each: true })
  variants!: string[];
}

export class EntityMergeDto implements EntityMergeReq {
  @IsString()
  bankId!: string;

  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => EntityMergeClusterDto)
  clusters!: EntityMergeClusterDto[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class EntityMergePreviewDto {
  @IsString()
  bankId!: string;

  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}

export class EntityMergeDetailDto {
  @IsString()
  bankId!: string;

  @IsString()
  canonical!: string;

  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  variants!: string[];
}

export class EntityMergeDismissDto implements EntityMergeDismissReq {
  @IsString()
  bankId!: string;

  @IsString()
  canonical!: string;

  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  variants!: string[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class EntityMergeDecisionQueryDto {
  @IsOptional()
  @Transform(({ obj, key, value }) => (obj[key] === '' ? undefined : value))
  @IsIn(ENTITY_MERGE_DECISION_STATUSES)
  status?: 'dismissed' | 'merged' | 'restored';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class EntityMergeRestoreBankDto {
  @IsString()
  bankId!: string;
}

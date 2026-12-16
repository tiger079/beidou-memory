import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import type { EntitiesBackfillReq } from '@shared/api.interface';

export class RetryDegradedDto {
  @IsString()
  bankId!: string;
}

export class BackfillEmbeddingsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(10)
  @Max(300)
  batchSize?: number;

  @IsOptional()
  @IsString()
  @IsIn(['world_facts', 'experiences', 'observations'])
  table?: 'world_facts' | 'experiences' | 'observations';
}

export class RefreshEmbeddingsDto {
  @IsString()
  @IsIn(['world_facts', 'experiences', 'observations'])
  table!: 'world_facts' | 'experiences' | 'observations';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(10)
  @Max(100)
  batchSize?: number;

  @IsOptional()
  @IsUUID()
  afterId?: string;
}

export class BackfillObservationEntitiesDto implements EntitiesBackfillReq {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  batchSize?: number;

  @IsOptional()
  @IsString()
  @IsIn(['observations', 'world_facts', 'experiences'])
  table?: 'observations' | 'world_facts' | 'experiences';
}

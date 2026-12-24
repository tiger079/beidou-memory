import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { SKILL_CANDIDATE_STATUSES } from '@shared/api.interface';

export class SkillCandidateListQueryDto {
  @IsUUID()
  bankId!: string;

  @IsOptional()
  @IsString()
  page?: string;

  @IsOptional()
  @IsString()
  pageSize?: string;

  @IsOptional()
  @Transform(({ obj, key, value }: { obj: Record<string, unknown>; key: string; value: unknown }) =>
    obj[key] === '' ? undefined : value,
  )
  @IsString()
  @IsIn(SKILL_CANDIDATE_STATUSES)
  status?: string;
}

export class SkillCandidateRejectDto {
  @IsUUID()
  bankId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}

export class SkillCandidateDecideDto {
  @IsUUID()
  bankId!: string;

  @IsOptional()
  @IsUUID()
  targetSkillId?: string;
}

import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import type { UpdateBankEmbeddingReq } from '@shared/api.interface';

export class BankSnapshotListQueryDto {
  @IsString()
  @IsNotEmpty()
  bankId!: string;
}

/** 手工快照目前只有一种触发来源，留字段是为了后续区分操作入口 */
export class CreateBankSnapshotDto {
  @IsOptional()
  @IsIn(['manual'])
  reason?: 'manual';
}

/** 删库必须逐字输入库名（前端 DangerAction 的 typeName 对齐本字段） */
export class DeleteBankDto {
  @IsString()
  @IsNotEmpty()
  confirmName!: string;
}

export class UpdateBankEmbeddingConfigDto implements UpdateBankEmbeddingReq {
  /** null = 清空库级覆盖，回落到环境变量 / 平台托管 */
  @ValidateIf(
    (_obj: unknown, value: unknown) => value !== null && value !== undefined,
  )
  @IsString()
  @MaxLength(128)
  model!: string | null;
}

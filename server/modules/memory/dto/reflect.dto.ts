import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import type { ReflectReq } from '@shared/api.interface';

export class ReflectDto implements ReflectReq {
  @IsUUID()
  bankId!: string;

  @IsString()
  @IsNotEmpty()
  query!: string;

  @IsOptional()
  @IsBoolean()
  writeBack?: boolean;

  // 非契约扩展字段：是否发送平台反思摘要通知
  @IsOptional()
  @IsBoolean()
  notify?: boolean;

  /** true 时应用 LLM 判定的结构化修订（撤回过时记忆 / 更新心智模型答案） */
  @IsOptional()
  @IsBoolean()
  applyRevisions?: boolean;
}

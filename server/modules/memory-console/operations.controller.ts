import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { Transform, Type, type TransformFnParams } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { NeedLogin } from '@server/platform/need-login.decorator';
import {
  OPERATION_KINDS,
  OPERATION_STATUSES,
  type OperationActionReq,
  type OperationActionResult,
  type OperationTaskList,
  type OperationTaskQuery,
} from '@shared/api.interface';
import { OperationsService } from './operations.service';

/** 空串 → undefined：前端 Select 的「全部」占位值不参与校验 */
const emptyToUndefined = ({
  obj,
  key,
  value,
}: TransformFnParams): unknown => (obj[key] === '' ? undefined : value);

class OperationTaskQueryDto implements OperationTaskQuery {
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  bankId?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn(OPERATION_KINDS)
  kind?: 'retain' | 'consolidate' | 'link_build' | 'document';

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn(OPERATION_STATUSES)
  status?: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

  @IsOptional()
  @Transform(emptyToUndefined)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number;
}

class OperationActionDto implements OperationActionReq {
  @IsIn(OPERATION_KINDS)
  kind!: 'retain' | 'consolidate' | 'link_build' | 'document';

  @IsUUID()
  id!: string;

  @IsUUID()
  bankId!: string;
}

@Controller('api/memory')
export class OperationsController {
  constructor(private readonly operations: OperationsService) {}

  @Get('operations')
  async list(
    @Query() query: OperationTaskQueryDto,
  ): Promise<OperationTaskList> {
    return this.operations.list(query);
  }

  @NeedLogin()
  @Post('operations/cancel')
  async cancel(
    @Body() dto: OperationActionDto,
  ): Promise<OperationActionResult> {
    return this.operations.cancel(dto);
  }

  @NeedLogin()
  @Post('operations/retry')
  async retry(
    @Body() dto: OperationActionDto,
  ): Promise<OperationActionResult> {
    return this.operations.retry(dto);
  }
}

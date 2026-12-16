import { Body, Controller, Post, Req } from '@nestjs/common';
import { NeedLogin } from '@server/platform/need-login.decorator';
import { readUserId } from '@server/platform/platform.types';
import type { Request } from 'express';
import type {
  RecallResponse,
  ReflectResult,
  RetainResult,
} from '@shared/api.interface';
import { RecallDto } from './dto/recall.dto';
import { ReflectDto } from './dto/reflect.dto';
import { RetainDto } from './dto/retain.dto';
import { RecallService } from './recall.service';
import { ReflectService } from './reflect.service';
import { RetainService } from './retain.service';

@Controller('api/memory')
export class MemoryController {
  constructor(
    private readonly retainService: RetainService,
    private readonly recallService: RecallService,
    private readonly reflectService: ReflectService,
  ) {}

  @NeedLogin()
  @Post('retain')
  async retain(@Body() dto: RetainDto): Promise<RetainResult> {
    return this.retainService.retain(dto);
  }

  @NeedLogin()
  @Post('recall')
  async recall(@Body() dto: RecallDto): Promise<RecallResponse> {
    return this.recallService.recall(dto);
  }

  @NeedLogin()
  @Post('reflect')
  async reflect(
    @Req() req: Request,
    @Body() dto: ReflectDto,
  ): Promise<ReflectResult> {
    return this.reflectService.reflect(
      dto,
      readUserId(req),
      dto.notify === true,
    );
  }
}

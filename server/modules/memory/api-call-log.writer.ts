import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { recordApiCall } from './api-call-log.shared';
import type { ApiCallInput } from './api-call-log.shared';

/** 供 MemoryModule 内的控制器 / 工具守卫写调用记录（控制台侧用 ApiCallLogService 读） */
@Injectable()
export class ApiCallLogWriter {
  private readonly logger = new Logger(ApiCallLogWriter.name);

  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
  ) {}

  record(input: ApiCallInput): void {
    recordApiCall(this.db, input, (message: string) => {
      this.logger.warn(`写调用记录失败：${message}`);
    });
  }
}

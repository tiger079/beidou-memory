import { Inject, Injectable } from '@nestjs/common';
import {
  NOTIFIER_PORT,
  type NotifierPort,
} from '@server/platform/notifier.port';

/**
 * 通知门面：业务只调本类，底层通道由 NOTIFIER_PORT 决定。
 * - 托管形态：平台消息插件实例
 * - 自部署形态：结构化日志 / 可选 webhook
 *
 * 端口实现自行负责失败隔离，本类不再包 try/catch（保留一层兜底防实现方遗漏）。
 */
@Injectable()
export class NotifyService {
  constructor(
    @Inject(NOTIFIER_PORT) private readonly notifier: NotifierPort,
  ) {}

  get channel(): string {
    return this.notifier.channel;
  }

  async sendSummary(
    receiverIds: string[],
    title: string,
    content: string,
  ): Promise<void> {
    await this.notifier.sendSummary(receiverIds, title, content);
  }
}

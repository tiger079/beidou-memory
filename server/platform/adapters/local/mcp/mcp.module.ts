import { Module } from '@nestjs/common';
import { MemoryModule } from '@server/modules/memory/memory.module';
import { LocalMcpController } from './mcp.controller';
import { LocalMcpService } from './mcp.service';

/**
 * 自部署原生 MCP server 模块（归属 `local`）。
 *
 * 与平台版 `server/mcp/`（`@McpTools` 装饰器 + 平台网关）**互不相干**：
 * 平台版被导出包剔除（`platform-aliases.mjs` 的 `PLATFORM_ONLY_PATHS`），
 * 这里用官方 `@modelcontextprotocol/sdk` 自己跑 Streamable HTTP，只在
 * `app.local.module.ts` 装配，托管形态零影响。
 *
 * 依赖 `MemoryModule` 导出的 BanksService / RecallService / RetainService /
 * SkillLifecycleService（工具侧不重写业务）。
 */
@Module({
  imports: [MemoryModule],
  controllers: [LocalMcpController],
  providers: [LocalMcpService],
  exports: [LocalMcpService],
})
export class LocalMcpModule {}

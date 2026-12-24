import type {} from 'express';

/**
 * Express.Request 增强：只声明视图渲染需要的最小字段。
 *
 * 与运行时声明形状**完全一致**
 * （都是可选属性），接口合并后无冲突；这样自部署构建不加载平台包时，
 * 平台保护的 `server/modules/view/view.controller.ts` 仍能通过类型检查。
 *
 * 注意：`userContext` 不在这里声明（平台侧是必填属性，重复声明会冲突），
 * 业务统一用 `readUserId(req)` 读取，见 platform.types.ts。
 */
declare global {
  namespace Express {
    interface Request {
      __platform_data__?: {
        userId?: string;
        tenantId?: number;
        csrfToken?: string;
        basename?: string;
        [key: string]: unknown;
      };
    }
  }
}

export {};

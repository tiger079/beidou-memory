/**
 * 构建期形态标记。
 *
 * `__SELFHOST__` 由两套 vite 配置的 `define` 注入（托管 false / 自部署 true），
 * 用于「只在自部署形态出现的入口」这类纯编排判断（如导航里的部署体检）。
 * 业务行为差异仍然走 `@client/src/platform/*` 门面，不要用本标记替代门面。
 *
 * 用 `typeof` 兜底：单测 / 非 vite 运行时里该标识不存在，读裸标识会 ReferenceError。
 * 声明放在 `types/global.d.ts`（不放在本文件）：`define` 是标识符文本替换，
 * 写在 `.ts` 里的 `declare const __SELFHOST__` 会被替换成非法声明。
 */
export const SELF_HOST_BUILD: boolean =
  typeof __SELFHOST__ !== 'undefined' && __SELFHOST__ === true;

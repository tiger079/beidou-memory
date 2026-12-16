/**
 * 关于页与版本说明页读 `APP_VERSION` 的入口。
 *
 * v1.67.1 起真正的常量在 `shared/version.ts`（服务端、打包脚本、前端共用一份），
 * 这里只做转发——已有 `import { APP_VERSION } from './latest'` 的调用点无需改动。
 */
export { APP_VERSION } from '@shared/version';

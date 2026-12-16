/**
 * 日志出口（主线默认本地实现）。
 *
 * 默认走 `./local/logger`（浏览器控制台分级输出），不依赖任何平台包。
 * 六个方法签名两侧一致：debug/info/warn/error/success 多参 + log 对象形态。
 */
export { logger } from './local/logger';

/**
 * 应用外壳出口（主线默认本地实现）。
 *
 * 默认走 `./local/app-shell`：QueryClientProvider + antd ConfigProvider（zh_CN）
 * + 本地错误兜底，全部是公开依赖，页面离开平台也能渲染。
 */
export { AppContainer, ErrorRender } from './local/app-shell';

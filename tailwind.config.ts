/**
 * 本地版 Tailwind 配置：与托管预设等价，但不依赖平台包。
 *
 * 托管预设实际只做两件事：darkMode=class、把平台 toolkit 包纳入 content 扫描。
 * 本地版不扫描平台包（没装它），只保留 darkMode 与业务源码扫描。
 *
 * 动画工具类由 `client/src/index.css` 里的 `@import "tw-animate-css"` 提供，
 * 因此这里**不能**再 require('tailwindcss-animate')：该包只是平台包的传递依赖，
 * 本地版剔除平台包后它就不存在，构建会因模块缺失失败。
 */
export default {
  darkMode: 'class',
  prefix: '',
  content: ['./client/src/**/*.{ts,tsx,css}'],
};

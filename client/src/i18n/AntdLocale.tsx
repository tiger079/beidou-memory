import { ConfigProvider, theme } from 'antd';
import type { ThemeConfig } from 'antd';
import enUS from 'antd/locale/en_US';
import zhCN from 'antd/locale/zh_CN';
import { useLanguageState } from './language-preference';

/**
 * antd 组件（目前只有 Table，经 @client/src/platform/table 出口）的暗色主题。
 * 不配的话 antd 默认走亮色：表格是一块白底，放在深色页面上（v1.95.0 修）。
 * 色值对齐 client/src/tailwind-theme.css 的 --card / --border / --foreground / --primary。
 */
const ANTD_DARK_THEME: ThemeConfig = {
  algorithm: theme.darkAlgorithm,
  token: {
    colorPrimary: '#e9a53f',
    colorBgContainer: 'transparent',
    colorBgElevated: '#101828',
    colorBorder: '#1a2438',
    colorBorderSecondary: '#1a2438',
    colorText: '#dfe7f5',
    colorTextSecondary: '#7e8aa5',
    colorTextTertiary: '#7e8aa5',
    colorFillAlter: 'rgba(255,255,255,0.03)',
    borderRadius: 10,
  },
};

const AntdLocale = ({ children }: { children: React.ReactNode }) => {
  const { resolved } = useLanguageState();
  return (
    <ConfigProvider locale={resolved === 'en' ? enUS : zhCN} theme={ANTD_DARK_THEME}>
      {children}
    </ConfigProvider>
  );
};

export default AntdLocale;

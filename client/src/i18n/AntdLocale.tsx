import { ConfigProvider } from 'antd';
import enUS from 'antd/locale/en_US';
import zhCN from 'antd/locale/zh_CN';
import { useLanguageState } from './language-preference';

const AntdLocale = ({ children }: { children: React.ReactNode }) => {
  const { resolved } = useLanguageState();
  return (
    <ConfigProvider locale={resolved === 'en' ? enUS : zhCN}>
      {children}
    </ConfigProvider>
  );
};

export default AntdLocale;

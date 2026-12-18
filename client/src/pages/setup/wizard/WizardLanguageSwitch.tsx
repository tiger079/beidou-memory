import { useTranslation } from 'react-i18next';
import { Button } from '@client/src/components/ui/button';
import {
  setLanguagePreference,
  useLanguageState,
} from '@client/src/i18n/language-preference';

const WizardLanguageSwitch: React.FC = () => {
  const { t } = useTranslation('setupWizard');
  const { resolved } = useLanguageState();

  return (
    <div
      role="group"
      aria-label={t('language.label')}
      className="flex items-center gap-1"
    >
      <Button
        type="button"
        size="sm"
        variant={resolved === 'zh-CN' ? 'default' : 'outline'}
        aria-pressed={resolved === 'zh-CN'}
        onClick={() => setLanguagePreference('zh-CN')}
      >
        {t('language.zh')}
      </Button>
      <Button
        type="button"
        size="sm"
        variant={resolved === 'en' ? 'default' : 'outline'}
        aria-pressed={resolved === 'en'}
        onClick={() => setLanguagePreference('en')}
      >
        {t('language.en')}
      </Button>
    </div>
  );
};

export default WizardLanguageSwitch;

import { Languages } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@client/src/components/ui/dropdown-menu';
import {
  setLanguagePreference,
  useLanguageState,
} from '@client/src/i18n/language-preference';

const LanguageEntry = ({
  collapsed,
  onNavigate,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
}) => {
  const { t } = useTranslation('nav');
  const { preference, resolved } = useLanguageState();
  const current =
    preference === 'auto'
      ? t('language.autoResolved', {
          lang: resolved === 'en' ? t('language.en') : t('language.zh'),
        })
      : preference === 'zh-CN'
        ? t('language.zh')
        : t('language.en');

  return (
    <div className="border-t p-3">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={t('language.aria', { current })}
            className={`flex w-full items-center gap-2.5 rounded-2xl px-3 py-2 text-left text-sm text-muted-foreground transition-colors hover:text-foreground ${
              collapsed ? 'justify-center' : ''
            }`}
          >
            <Languages className="h-4 w-4 shrink-0" aria-hidden />
            {!collapsed && (
              <span className="flex min-w-0 flex-col gap-0.5">
                <span>{t('language.label')}</span>
                <span className="truncate font-mono text-xs text-muted-foreground">
                  {current}
                </span>
              </span>
            )}
            {collapsed && <span className="sr-only">{current}</span>}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="top" className="w-48">
          <DropdownMenuRadioGroup
            value={preference}
            onValueChange={(value) => {
              if (value === 'auto' || value === 'zh-CN' || value === 'en') {
                setLanguagePreference(value);
              }
              onNavigate?.();
            }}
          >
            <DropdownMenuRadioItem value="auto">
              {t('language.auto')}
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="zh-CN">
              {t('language.zh')}
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="en">
              {t('language.en')}
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
};

export default LanguageEntry;

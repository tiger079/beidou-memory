import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Check, Languages, MoreHorizontal, ShieldCheck } from 'lucide-react';
import { Button } from '@client/src/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@client/src/components/ui/dropdown-menu';
import BrandIcon from '@client/src/components/BrandIcon';
import BankSelector from '@client/src/components/memory/BankSelector';
import { useBanks } from '@client/src/components/memory/BankContext';
import {
  setLanguagePreference,
  useLanguageState,
} from '@client/src/i18n/language-preference';
import { SELF_HOST_BUILD } from '@client/src/runtime-flags';
import { hrefForBankView } from '@client/src/components/memory/view-params-memory';
import { RailMenuButton } from './Rail';

interface HeaderBarProps {
  onOpenNav: () => void;
}

/**
 * 顶栏（v2）：品牌 + 记忆库选择 + 添加文档 + 角色 / 语言 / 更多。
 *
 * 与 v3 的差异（有意）：v3 的「选择智能体」与「角色开关」是 mock 数据，
 * 主站没有 agent 列表接口与 RBAC，因此这里用**真实的**记忆库选择器，
 * 角色只给只读入口（点进设置看说明），不做假开关。
 */
const HeaderBar = ({ onOpenNav }: HeaderBarProps) => {
  const { t } = useTranslation('shell');
  const { selectedBankId } = useBanks();
  const { preference, resolved } = useLanguageState();
  const [languageOpen, setLanguageOpen] = useState<boolean>(false);

  const documentHref: string = hrefForBankView(selectedBankId, 'documents');
  const languageLabel =
    preference === 'auto' ? t(`header.languageAuto`, { lang: resolved === 'en' ? 'EN' : '中文' }) : preference === 'en' ? 'EN' : '中文';

  return (
    <header className="relative z-20 flex h-14 shrink-0 items-center gap-2 border-b-4 border-primary-gradient bg-card px-3 sm:gap-3 sm:px-4">
      <RailMenuButton onClick={onOpenNav} />

      <Link to="/" className="flex shrink-0 items-center gap-2" aria-label={t('header.homeAria')}>
        <BrandIcon size={20} className="text-primary" />
        <span className="hidden flex-col leading-none sm:flex">
          <span className="text-sm font-semibold tracking-tight">北斗</span>
          <span className="mt-0.5 text-[10px] text-muted-foreground">BEIDOU MEMORY</span>
        </span>
      </Link>

      <div className="hidden h-6 w-px bg-border sm:block" />

      <BankSelector />

      <Button asChild variant="outline" size="sm" className="h-9 shrink-0 gap-1.5">
        <Link to={documentHref}>
          <span aria-hidden>＋</span>
          <span className="hidden sm:inline">{t('header.addDocument')}</span>
        </Link>
      </Button>

      <div className="flex-1" />

      <Button asChild variant="ghost" size="sm" className="h-9 shrink-0 gap-1.5 px-2">
        <Link to="/settings" aria-label={t('header.roleAria')}>
          <ShieldCheck className="h-4 w-4" aria-hidden />
          <span className="hidden text-xs text-muted-foreground sm:inline">{t('header.role')}</span>
        </Link>
      </Button>

      <DropdownMenu open={languageOpen} onOpenChange={setLanguageOpen}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="h-9 shrink-0 gap-1.5 px-2" aria-label={t('header.language')}>
            <Languages className="h-4 w-4" aria-hidden />
            <span className="hidden text-xs sm:inline">{languageLabel}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuLabel>{t('header.language')}</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={preference}
            onValueChange={(value) => {
              if (value === 'auto' || value === 'zh-CN' || value === 'en') {
                setLanguagePreference(value);
              }
            }}
          >
            <DropdownMenuRadioItem value="auto" className="justify-between">
              {t('header.languageAutoOption')}
              {preference === 'auto' && <Check className="h-3.5 w-3.5 text-primary" aria-hidden />}
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="zh-CN">中文</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="en">EN</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="h-9 shrink-0 gap-1.5 px-2" aria-label={t('header.more')}>
            <MoreHorizontal className="h-4 w-4" aria-hidden />
            <span className="hidden text-xs sm:inline">{t('header.more')}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuLabel>{t('header.global')}</DropdownMenuLabel>
          <DropdownMenuItem asChild>
            <Link to="/settings">{t('items.settings')}</Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link to="/version-notes">{t('items.versionNotes')}</Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link to="/about">{t('items.about')}</Link>
          </DropdownMenuItem>
          {SELF_HOST_BUILD && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link to="/setup">{t('items.setup')}</Link>
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
};

export default HeaderBar;

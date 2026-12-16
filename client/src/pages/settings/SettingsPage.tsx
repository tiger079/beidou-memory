import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  Info,
  Languages,
  MonitorSmartphone,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import PageShell from '@client/src/components/memory/PageShell';
import { SELF_HOST_BUILD } from '@client/src/runtime-flags';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent } from '@client/src/components/ui/card';
import { useUiVersion } from '@client/src/platform/ui-version';
import { LEGACY_PATH_PREFIX, UI_VERSION_STORAGE_KEY } from '@client/src/platform/local/ui-flag';
import {
  setMotionMode,
  useMotionState,
  type MotionMode,
} from '@client/src/platform/motion-preference';
import {
  setLanguagePreference,
  useLanguageState,
  type LanguagePreference,
} from '@client/src/i18n/language-preference';
import { APP_VERSION } from '@client/src/version-notes/latest';
import { useBackdropQualityReport } from '@client/src/components/backdrop-quality-store';
import type { QualityReason } from '@client/src/components/quality-policy';
import { cn } from '@client/src/lib/utils';

const optionClass = (active: boolean): string =>
  cn(
    'flex items-start gap-3 rounded-2xl border p-4 text-left transition-colors',
    active ? 'border-primary/60 bg-primary/10' : 'border-border bg-card hover:border-primary/30',
  );

const SettingsPage: React.FC = () => {
  const { t } = useTranslation('settings');
  const { t: tShell } = useTranslation('shell');
  const { version, source, setVersion } = useUiVersion();
  const motion = useMotionState();
  const backdrop = useBackdropQualityReport();
  const { preference, resolved } = useLanguageState();

  const sourceLabel =
    source === 'query'
      ? t('uiVersion.sourceQuery')
      : source === 'storage'
        ? t('uiVersion.sourceStorage')
        : t('uiVersion.sourceDefault');

  const versionOptions = [
    {
      value: 'v2' as const,
      title: t('uiVersion.v2Title'),
      body: t('uiVersion.v2Body'),
      icon: MonitorSmartphone,
    },
    {
      value: 'v1' as const,
      title: t('uiVersion.v1Title'),
      body: t('uiVersion.v1Body'),
      icon: RotateCcw,
    },
  ];

  const motionOptions: { value: MotionMode; label: string }[] = [
    {
      value: 'auto',
      label: `${tShell('settings.motionAuto')} · ${
        motion.systemReduced
          ? tShell('settings.motionAutoReduced')
          : tShell('settings.motionAutoPlaying')
      }`,
    },
    { value: 'on', label: tShell('settings.motionOn') },
    { value: 'off', label: tShell('settings.motionOff') },
  ];

  const backdropLabel = ((): string => {
    if (motion.disabled) return t('backdrop.qualityMotionOff');
    if (backdrop.quality === 'static') return t('backdrop.qualityStatic');
    if (backdrop.quality === 'low') return t('backdrop.qualityLow');
    return t('backdrop.qualityHigh');
  })();

  const languageOptions: { value: LanguagePreference; label: string }[] = [
    {
      value: 'auto',
      label: tShell('header.languageAuto', { lang: resolved === 'en' ? 'EN' : '中文' }),
    },
    { value: 'zh-CN', label: '中文' },
    { value: 'en', label: 'EN' },
  ];

  return (
    <PageShell title={t('title')} description={t('description')} icon={Info}>
      <Card>
        <CardContent className="flex flex-col gap-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-medium text-foreground">{t('uiVersion.label')}</h2>
              <p className="mt-1 text-xs text-muted-foreground">{t('uiVersion.hint')}</p>
            </div>
            <Badge variant="outline" className="font-mono text-[11px]">
              {version.toUpperCase()} · {sourceLabel}
            </Badge>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {versionOptions.map((option) => {
              const Icon = option.icon;
              const active = version === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  data-ui-version-option={option.value}
                  onClick={() => setVersion(option.value)}
                  className={optionClass(active)}
                >
                  <Icon
                    className={cn(
                      'mt-0.5 h-5 w-5 shrink-0',
                      active ? 'text-primary' : 'text-muted-foreground',
                    )}
                    aria-hidden
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-foreground">{option.title}</span>
                      {active && (
                        <Badge variant="outline" className="text-[11px]">
                          {t('uiVersion.current')}
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{option.body}</p>
                  </div>
                </button>
              );
            })}
          </div>

          <p className="text-xs text-muted-foreground">
            {t('uiVersion.persistHint', { key: UI_VERSION_STORAGE_KEY })}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-col gap-4 p-6">
          <div className="flex items-start gap-3">
            <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
            <div>
              <h2 className="text-sm font-medium text-foreground">{tShell('settings.motionTitle')}</h2>
              <p className="mt-1 text-xs text-muted-foreground">{tShell('settings.motionHint')}</p>
            </div>
          </div>
          <div
            className="grid gap-3 sm:grid-cols-3"
            role="group"
            aria-label={tShell('settings.motionTitle')}
          >
            {motionOptions.map((option) => {
              const active = motion.mode === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  data-motion-option={option.value}
                  onClick={() => setMotionMode(option.value)}
                  className={cn(
                    'rounded-2xl border px-4 py-3 text-left text-sm transition-colors',
                    active
                      ? 'border-primary/60 bg-primary/10 text-foreground'
                      : 'border-border bg-card text-muted-foreground hover:border-primary/30',
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card px-4 py-3"
            data-backdrop-quality-report={motion.disabled ? 'motion-off' : backdrop.quality}
          >
            <div>
              <p className="text-sm text-foreground">{t('backdrop.title')}</p>
              <p className="mt-1 text-xs text-muted-foreground">{t('backdrop.hint')}</p>
            </div>
            <div className="text-right">
              <p className="text-sm text-foreground" data-backdrop-quality-label>
                {backdropLabel}
              </p>
              <p className="mt-1 font-mono text-xs tabular-nums text-muted-foreground">
                {backdrop.fps === null
                  ? t('backdrop.sampling')
                  : t('backdrop.withFps', { fps: backdrop.fps })}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {SELF_HOST_BUILD && (
        <Card>
          <CardContent className="flex flex-col gap-4 p-6">
            <div className="flex items-start gap-3">
              <RotateCcw className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
              <div>
                <h2 className="text-sm font-medium text-foreground">
                  {t('introReplay.title')}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {t('introReplay.body')}
                </p>
              </div>
            </div>
            <Button asChild variant="outline" size="sm" className="self-start">
              <Link to="/setup/welcome?intro=1">{t('introReplay.action')}</Link>
            </Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="flex flex-col gap-4 p-6">
          <div className="flex items-start gap-3">
            <Languages className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
            <div>
              <h2 className="text-sm font-medium text-foreground">
                {tShell('settings.languageTitle')}
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {tShell('settings.languageHint')}
              </p>
            </div>
          </div>
          <div
            className="grid gap-3 sm:grid-cols-3"
            role="group"
            aria-label={tShell('settings.languageTitle')}
          >
            {languageOptions.map((option) => {
              const active = preference === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  data-language-option={option.value}
                  onClick={() => setLanguagePreference(option.value)}
                  className={cn(
                    'rounded-2xl border px-4 py-3 text-left text-sm transition-colors',
                    active
                      ? 'border-primary/60 bg-primary/10 text-foreground'
                      : 'border-border bg-card text-muted-foreground hover:border-primary/30',
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-col gap-3 p-6">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
            <div>
              <h2 className="text-sm font-medium text-foreground">{tShell('settings.roleTitle')}</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {tShell('settings.roleBody')}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="py-0">
        <CardContent className="flex flex-col gap-3 p-5">
          <h2 className="text-sm font-medium text-foreground">{t('legacy.title')}</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">{t('legacy.body')}</p>
          <ul className="flex flex-col gap-1.5 text-xs text-muted-foreground">
            <li>
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono">{`?ui=v1`}</code>{' '}
              {t('legacy.byQuery')}
            </li>
            <li>
              <Link
                to={`${LEGACY_PATH_PREFIX}/`}
                className="font-mono text-primary underline-offset-2 hover:underline"
              >
                {LEGACY_PATH_PREFIX}/…
              </Link>{' '}
              {t('legacy.byPrefix')}
            </li>
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-col gap-2 p-6">
          <h2 className="text-sm font-medium text-foreground">{tShell('settings.aboutTitle')}</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {tShell('settings.aboutBody')}
          </p>
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span className="font-mono">北斗 v{APP_VERSION}</span>
            <Link to="/about" className="text-primary underline-offset-2 hover:underline">
              {tShell('items.about')}
            </Link>
          </div>
        </CardContent>
      </Card>
    </PageShell>
  );
};

export default SettingsPage;

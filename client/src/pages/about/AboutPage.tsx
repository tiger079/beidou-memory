import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Info, Plug } from 'lucide-react';
import BrandIcon from '@client/src/components/BrandIcon';
import PageShell from '@client/src/components/memory/PageShell';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent } from '@client/src/components/ui/card';
import { APP_VERSION } from '@client/src/version-notes/latest';

const AboutPage: React.FC = () => {
  const { t } = useTranslation('system');

  return (
    <PageShell
      title={t('about.title')}
      description={t('about.description')}
      icon={Info}
    >
      <Card>
        <CardContent className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:gap-6">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-primary/30 bg-primary/10 text-primary">
            <BrandIcon size={40} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-xl font-medium tracking-tight">北斗</span>
              <Badge variant="outline" className="font-mono text-[11px] font-semibold">
                {APP_VERSION}
              </Badge>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{t('about.tagline')}</p>
            <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
              BEIDOU — knowledge, connected
            </p>
          </div>
        </CardContent>
      </Card>

      <Card className="py-0">
        <CardContent className="flex flex-col gap-2 p-5">
          <span className="text-xs font-medium text-muted-foreground">
            {t('about.positioningLabel')}
          </span>
          <p className="text-sm leading-relaxed text-foreground">
            {t('about.positioningBody')}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border bg-card">
              <Plug className="h-4 w-4 text-primary" aria-hidden />
            </div>
            <div>
              <p className="text-sm font-medium">{t('about.mcpTitle')}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {t('about.mcpBody')}
              </p>
            </div>
          </div>
          <Button asChild className="shrink-0">
            <Link to="/agents">
              {t('about.mcpAction')}
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
            </Link>
          </Button>
        </CardContent>
      </Card>

      <Card className="py-0">
        <CardContent className="flex flex-col gap-3 p-5">
          <span className="text-xs font-medium text-muted-foreground">
            {t('about.aboutProject')}
          </span>
          <dl className="flex flex-col gap-2 text-sm">
            <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
              <dt className="shrink-0 font-mono text-[11px] text-muted-foreground sm:w-20 sm:pt-1">
                {t('about.devLabel')}
              </dt>
              <dd className="leading-relaxed text-foreground">tiger079</dd>
            </div>
            <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
              <dt className="shrink-0 font-mono text-[11px] text-muted-foreground sm:w-20 sm:pt-1">
                {t('about.licenseLabel')}
              </dt>
              <dd className="leading-relaxed text-foreground">
                {t('about.licenseValue')}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
              <dt className="shrink-0 font-mono text-[11px] text-muted-foreground sm:w-20 sm:pt-1">
                {t('about.thirdPartyLabel')}
              </dt>
              <dd className="leading-relaxed text-foreground">
                {t('about.thirdParty')}
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>
    </PageShell>
  );
};

export default AboutPage;

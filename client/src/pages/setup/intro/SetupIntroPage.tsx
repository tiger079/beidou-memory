import { useCallback } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { Button } from '@client/src/components/ui/button';
import { formatApiError, describeApiError } from '@shared/api-error-envelope';
import { useSetupStatus } from '../wizard/use-setup-wizard';
import IntroStage from './IntroStage';
import { stripIntroParam } from './intro-config';
import {
  introTargetOf,
  markIntroSeen,
  shouldPlayIntroInLocation,
} from './intro-storage';

const IntroLoading: React.FC = () => {
  const { t } = useTranslation('setupIntro');
  return (
    <div
      className="flex h-[100dvh] min-h-[480px] items-center justify-center bg-background"
      aria-busy="true"
      aria-label={t('checkingAria')}
    >
      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden />
    </div>
  );
};

const SetupIntroPage: React.FC = () => {
  const { t } = useTranslation('setupIntro');
  const navigate = useNavigate();
  const location = useLocation();
  const query = useSetupStatus();
  const search = location.search;

  const enter = useCallback((): void => {
    markIntroSeen();
    navigate(introTargetOf(search), {
      replace: true,
      state: { introFlash: true },
    });
  }, [navigate, search]);

  const skip = useCallback((): void => {
    markIntroSeen();
    navigate(introTargetOf(search), { replace: true });
  }, [navigate, search]);

  if (query.isLoading) return <IntroLoading />;

  if (query.isError) {
    const error = describeApiError(query.error, t('statusLoadFailed'));
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-background p-6">
        <section className="flex w-full max-w-md flex-col gap-3 rounded-2xl border border-destructive/40 bg-card p-6">
          <div className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="h-4 w-4" aria-hidden />
            <h1 className="text-base font-medium">{t('errorTitle')}</h1>
          </div>
          <p className="break-words text-xs leading-relaxed text-muted-foreground">
            {formatApiError(error, t('statusLoadFailed'))}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="self-start"
            onClick={() => void query.refetch()}
          >
            {t('retry')}
          </Button>
        </section>
      </div>
    );
  }

  if (query.data?.available === false) {
    return <Navigate to={{ pathname: '/setup', search }} replace />;
  }

  if (!shouldPlayIntroInLocation(search)) {
    return <Navigate to={{ pathname: '/setup', search: stripIntroParam(search) }} replace />;
  }

  return <IntroStage onEnter={enter} onSkip={skip} />;
};

export default SetupIntroPage;

import { Globe2, Landmark, LayoutDashboard } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { useLocation, useNavigate } from 'react-router-dom';
import { useBanks } from '@client/src/components/memory/BankContext';
import { viewOfLocation } from '@client/src/components/memory/bank-views';
import { Button } from '@client/src/components/ui/button';

const GLOBAL_OPTION = '__global__';

const BankSelector = () => {
  const { t } = useTranslation('bank');
  const location = useLocation();
  const navigate = useNavigate();
  const { banks, selectedBankId, selectBank, loading, error, refresh } = useBanks();
  const inBankScope: boolean =
    viewOfLocation(location.pathname, location.search) !== null;
  const value: string | undefined = inBankScope
    ? selectedBankId || undefined
    : GLOBAL_OPTION;

  return (
    <div className="flex items-center gap-2">
      <Landmark className="hidden h-4 w-4 text-primary sm:block" aria-hidden />
      <Select
        value={value}
        onValueChange={(next: string) => {
          if (next === GLOBAL_OPTION) {
            navigate('/');
            return;
          }
          selectBank(next);
        }}
      >
        <SelectTrigger
          size="sm"
          className="w-40 font-mono text-xs sm:w-56"
          aria-label={t('switchBank')}
        >
          <SelectValue
            placeholder={
              loading ? t('loading') : banks.length === 0 ? t('empty') : t('placeholder')
            }
          />
        </SelectTrigger>
        <SelectContent>
          {error !== null && (
            <div className="flex flex-col items-start gap-2 px-2 py-1.5">
              <span className="text-xs text-destructive">{error}</span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void refresh()}
                aria-label={t('reload')}
              >
                {t('common:retry')}
              </Button>
            </div>
          )}
          <SelectItem value={GLOBAL_OPTION}>
            <span className="flex items-center gap-2">
              <LayoutDashboard className="h-3 w-3 text-primary" aria-hidden />
              {t('globalOption')}
            </span>
          </SelectItem>
          <SelectSeparator />
          {banks.map((bank) => (
            <SelectItem key={bank.id} value={bank.id}>
              <span className="flex items-center gap-2">
                {bank.isShared && <Globe2 className="h-3 w-3 text-muted-foreground" aria-hidden />}
                {bank.name}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
};

export default BankSelector;

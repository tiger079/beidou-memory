import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ChevronDown,
  Eye,
  EyeOff,
  Plus,
  Trash2,
} from 'lucide-react';
import { Button } from '@client/src/components/ui/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@client/src/components/ui/collapsible';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import { Textarea } from '@client/src/components/ui/textarea';
import {
  createAccountRow,
  type WizardAccountRow,
  type WizardAccountRowErrors,
} from './wizard-form';

interface WizardAccountsEditorProps {
  rows: WizardAccountRow[];
  errors: Record<string, WizardAccountRowErrors>;
  jsonText: string;
  jsonError: string | null;
  onChangeRows: (rows: WizardAccountRow[]) => void;
  onChangeJson: (text: string) => void;
}

const RowError: React.FC<{ message?: string }> = ({ message }) =>
  message !== undefined ? (
    <p className="text-xs leading-relaxed text-destructive" role="alert">
      {message}
    </p>
  ) : null;

/**
 * 第 4 步账号表单。
 *
 * 行是普通用户入口；高级 JSON 与行双向同步。JSON 只负责把用户输入原样
 * 转成 `CONSOLE_USERS` 的既有格式，不改后端存储协议。
 */
const WizardAccountsEditor: React.FC<WizardAccountsEditorProps> = ({
  rows,
  errors,
  jsonText,
  jsonError,
  onChangeRows,
  onChangeJson,
}) => {
  const { t } = useTranslation('setupWizard');
  const [visible, setVisible] = useState<Set<string>>(new Set());
  const toggleVisible = (key: string): void => {
    setVisible((previous: Set<string>) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const updateRow = (key: string, patch: Partial<WizardAccountRow>): void => {
    onChangeRows(
      rows.map((row: WizardAccountRow) =>
        row.key === key ? { ...row, ...patch } : row,
      ),
    );
  };
  const removeRow = (key: string): void => {
    if (rows.length <= 1) return;
    onChangeRows(rows.filter((row: WizardAccountRow) => row.key !== key));
  };

  return (
    <div className="flex flex-col gap-3" data-testid="wizard-accounts-editor">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium">{t('accountsEditor.heading')}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t('accountsEditor.hint')}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChangeRows([...rows, createAccountRow()])}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden />
          {t('accountsEditor.add')}
        </Button>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive" role="alert">
          {t('accountsEditor.empty')}
        </p>
      ) : null}

      <div className="flex flex-col gap-3">
        {rows.map((row: WizardAccountRow, index: number) => {
          const rowErrors: WizardAccountRowErrors = errors[row.key] ?? {};
          const hasHash: boolean = (row.passwordHash ?? '').trim().length > 0;
          return (
            <div
              key={row.key}
              className="flex flex-col gap-2 rounded-2xl border border-border bg-secondary/20 p-3"
              data-testid={`wizard-account-row-${String(index)}`}
            >
              <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
                <div className="flex flex-col gap-1">
                  <Label htmlFor={`${row.key}-name`}>{t('accountsEditor.username')}</Label>
                  <Input
                    id={`${row.key}-name`}
                    value={row.name}
                    autoComplete="username"
                    onChange={(event) => updateRow(row.key, { name: event.target.value })}
                    aria-invalid={rowErrors.name !== undefined}
                  />
                  <RowError message={rowErrors.name} />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor={`${row.key}-password`}>{t('accountsEditor.password')}</Label>
                  <div className="relative">
                    <Input
                      id={`${row.key}-password`}
                      type={visible.has(row.key) ? 'text' : 'password'}
                      value={row.password}
                      autoComplete="new-password"
                      disabled={hasHash}
                      placeholder={
                        hasHash
                          ? t('accountsEditor.passwordHashPlaceholder')
                          : t('accountsEditor.passwordPlaceholder')
                      }
                      onChange={(event) => updateRow(row.key, { password: event.target.value })}
                      aria-invalid={rowErrors.password !== undefined}
                      className="pr-9"
                    />
                    {!hasHash ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="absolute right-0.5 top-0.5 h-8 w-8"
                        aria-label={
                          visible.has(row.key)
                            ? t('accountsEditor.hidePassword')
                            : t('accountsEditor.showPassword')
                        }
                        onClick={() => toggleVisible(row.key)}
                      >
                        {visible.has(row.key) ? (
                          <EyeOff className="h-3.5 w-3.5" aria-hidden />
                        ) : (
                          <Eye className="h-3.5 w-3.5" aria-hidden />
                        )}
                      </Button>
                    ) : null}
                  </div>
                  <RowError message={rowErrors.password} />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor={`${row.key}-confirm`}>
                    {t('accountsEditor.confirmPassword')}
                  </Label>
                  <Input
                    id={`${row.key}-confirm`}
                    type={visible.has(row.key) ? 'text' : 'password'}
                    value={row.confirmPassword}
                    autoComplete="new-password"
                    disabled={hasHash}
                    placeholder={
                      hasHash
                        ? t('accountsEditor.passwordHashPlaceholder')
                        : t('accountsEditor.confirmPlaceholder')
                    }
                    onChange={(event) => updateRow(row.key, { confirmPassword: event.target.value })}
                    aria-invalid={rowErrors.confirmPassword !== undefined}
                  />
                  <RowError message={rowErrors.confirmPassword} />
                </div>
                <div className="flex items-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t('accountsEditor.removeAria', {
                      name:
                        row.name.trim().length > 0
                          ? row.name
                          : String(index + 1),
                    })}
                    disabled={rows.length <= 1}
                    onClick={() => removeRow(row.key)}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                </div>
              </div>
              {hasHash ? (
                <p className="text-xs text-muted-foreground">
                  {t('accountsEditor.hashNote')}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>

      <Collapsible>
        <CollapsibleTrigger asChild>
          <Button type="button" variant="ghost" size="sm" className="w-fit gap-1.5 px-0">
            <ChevronDown className="h-3.5 w-3.5" aria-hidden />
            {t('accountsEditor.advanced')}
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="pt-2">
          <Textarea
            value={jsonText}
            rows={8}
            spellCheck={false}
            className="font-mono text-xs focus-visible:border-primary focus-visible:ring-primary/30"
            aria-label={t('accountsEditor.jsonAria')}
            placeholder={t('accountsEditor.jsonPlaceholder')}
            onChange={(event) => onChangeJson(event.target.value)}
          />
          {jsonError !== null ? (
            <p className="mt-1 text-xs leading-relaxed text-destructive" role="alert">
              {jsonError}
            </p>
          ) : (
            <p className="mt-1 text-xs text-muted-foreground">
              {t('accountsEditor.jsonHint')}
            </p>
          )}
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
};

export default WizardAccountsEditor;

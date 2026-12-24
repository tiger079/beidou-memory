import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronsUpDown } from 'lucide-react';
import { Button } from '@client/src/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from '@client/src/components/ui/command';
import { Input } from '@client/src/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@client/src/components/ui/popover';

interface WizardModelComboboxProps {
  id?: string;
  value: string;
  options: string[];
  dimsByModel?: Map<string, number>;
  placeholder: string;
  ariaLabel: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  onCommit?: (value: string) => void;
}

/**
 * 可手输 + 可搜索下拉的模型字段。
 *
 * 没检测到 /models 时仍然是普通输入框：自定义网关不实现列表接口是允许的。
 */
const WizardModelCombobox: React.FC<WizardModelComboboxProps> = ({
  id,
  value,
  options,
  dimsByModel,
  placeholder,
  ariaLabel,
  onChange,
  onBlur,
  onCommit,
}) => {
  const { t } = useTranslation('setupWizard');
  const [open, setOpen] = useState(false);
  const pick = (model: string): void => {
    onChange(model);
    setOpen(false);
    onCommit?.(model);
  };

  return (
    <div className="flex min-w-0 items-center gap-2">
      <Input
        id={id}
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        aria-label={ariaLabel}
        className="focus-visible:border-primary focus-visible:ring-primary/30"
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => {
          onBlur?.();
          onCommit?.(value);
        }}
      />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="shrink-0"
            aria-label={t('combobox.pickAria', { label: ariaLabel })}
            aria-expanded={open}
          >
            <ChevronsUpDown className="h-4 w-4" aria-hidden />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          className="w-[min(440px,calc(100vw-2rem))] p-0"
        >
          <Command>
            <CommandInput
              placeholder={t('combobox.searchPlaceholder')}
              aria-label={t('combobox.searchAria')}
            />
            <CommandList>
              <CommandEmpty>
                {options.length === 0
                  ? t('combobox.emptyNoResults')
                  : t('combobox.emptyNoMatch')}
              </CommandEmpty>
              {options.map((model: string) => {
                const dims: number | undefined = dimsByModel?.get(model);
                return (
                  <CommandItem
                    key={model}
                    value={model}
                    onSelect={() => pick(model)}
                    className="gap-2"
                  >
                    <span className="min-w-0 flex-1 truncate font-mono text-xs">
                      {model}
                    </span>
                    {dims !== undefined ? (
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        {t('combobox.recommendedDims', { dims: String(dims) })}
                      </span>
                    ) : null}
                    {model === value ? (
                      <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
                    ) : null}
                  </CommandItem>
                );
              })}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
};

export default WizardModelCombobox;

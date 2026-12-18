import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Copy } from 'lucide-react';
import { Button } from '@client/src/components/ui/button';

const copyText = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};

/** 复制命令的小按钮（命令都在代码块里，复制值即该代码块全文） */
const WizardCopyButton: React.FC<{ text: string; label?: string }> = ({
  text,
  label,
}) => {
  const { t } = useTranslation('setupWizard');
  const [copied, setCopied] = useState<boolean>(false);

  const handleCopy = (): void => {
    void copyText(text).then((ok: boolean) => {
      if (!ok) return;
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <Button type="button" variant="ghost" size="sm" onClick={handleCopy}>
      {copied ? (
        <Check className="h-3.5 w-3.5" aria-hidden />
      ) : (
        <Copy className="h-3.5 w-3.5" aria-hidden />
      )}
      {copied ? t('common.copied') : (label ?? t('common.copy'))}
      {copied ? null : <span className="sr-only">{text}</span>}
    </Button>
  );
};

export default WizardCopyButton;

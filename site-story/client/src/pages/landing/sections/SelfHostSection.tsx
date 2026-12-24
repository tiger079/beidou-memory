import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Github } from 'lucide-react';
import { UniversalLink } from '@/shims/toolkit';
import { Button } from '@/components/ui/button';
import SectionShell from '@client/src/components/landing/SectionShell';
import Reveal from '@client/src/components/landing/Reveal';
import PixelCounter from '@client/src/components/landing/PixelCounter';
import WhaleMascot from '@client/src/components/mascot/WhaleMascot';
import { usePrefersReducedMotion } from '@client/src/hooks/usePrefersReducedMotion';
import { cn } from '@/lib/utils';
import { useLanguage } from '@client/src/i18n/LanguageContext';
import { REPO_URL, SECTION_IDS } from '../site';
import { selfHostCopy } from '../copy/selfhost';
import type {
  SelfHostChipItem,
  SelfHostCopy,
  SelfHostMetric,
} from '../copy/selfhost';

interface ChipListProps {
  title: string;
  items: SelfHostChipItem[];
}

const ChipList: React.FC<ChipListProps> = ({ title, items }) => (
  <div>
    <h3 className="font-display text-lg md:text-xl">{title}</h3>
    <ul className="mt-3 flex flex-col gap-2">
      {items.map((item: SelfHostChipItem) => (
        <li
          key={item.name}
          className="flex flex-col gap-1.5 rounded-lg border border-border bg-card px-4 py-3"
        >
          <span className="tnum inline-flex w-fit items-center rounded-full bg-accent-light px-3 py-1 text-sm font-medium text-accent-dark">
            {item.name}
          </span>
          <span className="text-sm leading-relaxed text-muted-foreground md:text-base">
            {item.hint}
          </span>
        </li>
      ))}
    </ul>
  </div>
);

const SelfHostSection: React.FC = () => {
  const { lang } = useLanguage();
  const reduced: boolean = usePrefersReducedMotion();
  const t: SelfHostCopy = selfHostCopy[lang];
  const [copied, setCopied] = useState<boolean>(false);
  const [copyFailed, setCopyFailed] = useState<boolean>(false);
  const codeRef = useRef<HTMLElement | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect((): (() => void) => {
    return (): void => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const selectCommand = (): void => {
    const el: HTMLElement | null = codeRef.current;
    if (!el || typeof window.getSelection !== 'function') {
      return;
    }
    const selection: Selection | null = window.getSelection();
    if (!selection) {
      return;
    }
    const range: Range = document.createRange();
    range.selectNodeContents(el);
    selection.removeAllRanges();
    selection.addRange(range);
  };

  const handleCopy = async (): Promise<void> => {
    const clipboard: Clipboard | undefined =
      typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    if (!clipboard || typeof clipboard.writeText !== 'function') {
      setCopied(false);
      setCopyFailed(true);
      selectCommand();
      return;
    }
    try {
      await clipboard.writeText(t.command);
      setCopyFailed(false);
      setCopied(true);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout((): void => {
        setCopied(false);
      }, 2000);
    } catch {
      setCopied(false);
      setCopyFailed(true);
      selectCommand();
    }
  };

  return (
    <SectionShell
      id={SECTION_IDS.selfhost}
      eyebrow={t.eyebrow}
      title={t.title}
      lead={t.lead}
      tone="sea"
    >
      <div className="grid gap-6 md:grid-cols-2 md:gap-8">
        <Reveal className="min-w-0">
          <div className="flex h-full flex-col gap-6">
            <div className="rounded-2xl border border-border bg-card p-6 shadow-sm transition-[box-shadow,border-color] duration-[var(--dur-fast)] hover:border-primary hover:shadow-md md:p-8">
              <p className="text-base leading-relaxed text-muted-foreground md:text-lg">
                {t.commandIntro}
              </p>
              <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1 rounded-lg border border-border bg-sea-soft px-4 py-3">
                  <code
                    ref={codeRef}
                    className="tnum block select-all whitespace-pre-wrap break-all text-sm leading-relaxed text-sea-deep md:text-base"
                  >
                    {t.command}
                  </code>
                </div>
                <Button
                  type="button"
                  size="lg"
                  onClick={handleCopy}
                  className={cn(
                    'w-full shrink-0 rounded-full sm:w-auto',
                    copied &&
                      'border-transparent bg-success text-success-foreground',
                  )}
                >
                  {copied ? (
                    <Check aria-hidden="true" />
                  ) : (
                    <Copy aria-hidden="true" />
                  )}
                  {copied ? t.copiedLabel : t.copyLabel}
                </Button>
              </div>
              <p
                role="status"
                aria-live="polite"
                className={cn(
                  copyFailed
                    ? 'mt-3 text-sm leading-relaxed text-destructive'
                    : 'sr-only',
                )}
              >
                {copyFailed
                  ? t.copyFailedHint
                  : copied
                    ? t.copiedLabel
                    : ''}
              </p>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground md:text-base">
                {t.agentHint}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {t.prerequisites}
              </p>
            </div>

            <ChipList title={t.stackTitle} items={t.stacks} />
            <ChipList title={t.accessTitle} items={t.access} />

            <div>
              <Button
                size="lg"
                asChild
                className="rounded-full border-transparent bg-coral text-base font-semibold text-sea-deep"
              >
                <UniversalLink to={REPO_URL} target="_blank" rel="noreferrer">
                  <Github aria-hidden="true" />
                  {t.repoButton}
                </UniversalLink>
              </Button>
            </div>
          </div>
        </Reveal>

        <Reveal delay={150} className="min-w-0">
          <div className="pixel-panel flex flex-col self-start p-4 md:p-5">
            <div className="pixel-panel-head -mx-4 -mt-4 mb-4 md:-mx-5 md:-mt-5">
              <div className="min-w-0">
                <span className="pixel-title block">{t.pixelBlockTitle}</span>
                <h3 className="font-display mt-1 text-lg leading-snug md:text-xl">
                  {t.metricsTitle}
                </h3>
              </div>
              <WhaleMascot
                mood="happy"
                pixelState="painting"
                size={112}
                animated={!reduced}
                label={t.mascotLabel}
                className="shrink-0"
              />
            </div>
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {t.metrics.map((metric: SelfHostMetric) => (
                <PixelCounter
                  key={metric.label}
                  value={metric.value}
                  label={metric.label}
                />
              ))}
            </ul>
            <p className="tnum mt-5 text-sm text-muted-foreground">
              {t.metricsNote}
            </p>
          </div>
        </Reveal>
      </div>
    </SectionShell>
  );
};

export default SelfHostSection;

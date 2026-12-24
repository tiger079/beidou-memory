import React from 'react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import WhaleMascot from '@client/src/components/mascot/WhaleMascot';
import Reveal from '@client/src/components/landing/Reveal';
import { useLanguage } from '@client/src/i18n/LanguageContext';
import { UniversalLink } from '@/shims/toolkit';
import { SECTION_IDS } from '../site';
import { heroCopy, type HeroCopy } from '../copy/hero';

const HeroSection: React.FC = () => {
  const { lang } = useLanguage();
  const t: HeroCopy = heroCopy[lang];

  return (
    <section
      id={SECTION_IDS.hero}
      className="relative z-10 flex min-h-[calc(100dvh-72px)] scroll-mt-20 flex-col items-center justify-center overflow-x-clip px-5 py-16 text-center md:px-8 md:py-20"
    >
      <div
        className="pointer-events-none fixed inset-0 z-0 overflow-clip"
        aria-hidden="true"
      >
        <div className="absolute inset-0 bg-sea-10" />
        <div
          className="absolute left-1/2 aspect-square -translate-x-1/2 rounded-full"
          style={{
            width: 'max(116dvw, 166.186dvh)',
            top: 'calc(-1 * max(73.421dvw, 105.186dvh))',
            backgroundImage:
              'linear-gradient(180deg, var(--sea-10) 68%, var(--sea-6) 86%)',
          }}
        />
      </div>

      <div className="relative z-10 mx-auto flex w-full min-w-0 max-w-5xl flex-col items-center">
        <Reveal className="flex w-full flex-col items-center">
          <span className="pixel-eyebrow inline-flex items-center rounded-full border border-background/20 bg-background/10 px-4 py-1.5 text-xs font-medium text-background">
            {t.eyebrow}
          </span>
          <h1
            className={cn(
              'font-display mt-5 w-full max-w-6xl text-balance text-[40px] font-bold leading-[0.95] text-background md:text-[64px] md:leading-[0.92]',
              lang === 'zh' && 'lg:text-[60px] xl:text-[64px]',
            )}
          >
            <span
              className={cn(
                'block w-full min-w-0 break-words',
                lang === 'zh' && 'xl:whitespace-nowrap',
              )}
            >
              {t.claim}
            </span>
            <span className="mt-1 block w-full min-w-0 break-words text-primary brightness-150 saturate-125 md:mt-2">
              {t.promise}
            </span>
          </h1>

          <div
            className="my-6 flex justify-center md:my-8"
            data-flying-logo-origin
          >
            <WhaleMascot
              mood="welcome"
              pixelState="idle"
              variant="figure"
              size={300}
              priority
              label={t.mascotLabel}
              className="h-auto w-[220px] md:w-[300px]"
            />
          </div>

          <p className="mx-auto max-w-2xl text-pretty text-base leading-relaxed text-background/75 md:text-lg">
            {t.lead}
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
            <Button
              size="lg"
              asChild
              className="rounded-full border-transparent bg-coral text-base font-semibold text-sea-deep"
            >
              <UniversalLink to={`#${SECTION_IDS.start}`}>{t.cta}</UniversalLink>
            </Button>
            <Button
              size="lg"
              variant="ghost"
              asChild
              className="rounded-full border-background/30 bg-background/10 text-base text-background hover:bg-background/20 hover:text-background"
            >
              <UniversalLink to={`#${SECTION_IDS.theater}`}>
                {t.secondary}
              </UniversalLink>
            </Button>
          </div>
          <ul className="mt-6 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-background/70">
            {t.badges.map((badge: string, index: number) => (
              <li key={badge} className="inline-flex items-center gap-3">
                {index > 0 ? (
                  <span aria-hidden="true" className="text-background/35">
                    ·
                  </span>
                ) : null}
                {badge}
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </section>
  );
};

export default HeroSection;

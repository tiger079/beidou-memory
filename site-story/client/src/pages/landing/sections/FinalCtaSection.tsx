import React from 'react';
import { Button } from '@/components/ui/button';
import WhaleMascot from '@client/src/components/mascot/WhaleMascot';
import Reveal from '@client/src/components/landing/Reveal';
import { useLanguage } from '@client/src/i18n/LanguageContext';
import { UniversalLink } from '@/shims/toolkit';
import { REPO_URL, SECTION_IDS } from '../site';
import { ctaCopy, type CtaCopy } from '../copy/cta';

const FinalCtaSection: React.FC = () => {
  const { lang } = useLanguage();
  const t: CtaCopy = ctaCopy[lang];

  return (
    <section
      id={SECTION_IDS.cta}
      className="relative z-10 scroll-mt-20 bg-sea-soft py-20 md:py-32"
    >
      <div className="mx-auto max-w-6xl px-5 md:px-8">
        <Reveal>
          <div className="flex flex-col items-center gap-8 rounded-2xl border border-border bg-card p-8 text-center shadow-sm md:p-12">
            <WhaleMascot mood="happy" pixelState="waving" size={180} label={t.mascotLabel} />
            <h2 className="font-display max-w-2xl text-balance text-[36px] font-bold leading-[0.95] text-sea-deep md:text-[56px] md:leading-[0.92]">
              {t.title}
            </h2>
            <p className="max-w-xl text-pretty text-base leading-relaxed text-muted-foreground md:text-lg">
              {t.lead}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-4">
              <Button
                size="lg"
                asChild
                className="rounded-full border-transparent bg-coral text-base font-semibold text-sea-deep"
              >
                <UniversalLink to={`#${SECTION_IDS.start}`}>
                  {t.cta}
                </UniversalLink>
              </Button>
              <Button
                size="lg"
                variant="outline"
                asChild
                className="rounded-full text-base"
              >
                <UniversalLink to={REPO_URL} target="_blank" rel="noreferrer">
                  {t.repo}
                </UniversalLink>
              </Button>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
};

export default FinalCtaSection;

import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';

import { UniversalLink } from '@/shims/toolkit';
import {
  HERO_BUILD_META,
  HERO_DATA_NOTE,
  OPEN_SOURCE_REPO,
  heroMetrics,
  type BeidouMetric,
} from '@/data/beidou';

import ThreeBoundary from '../three/ThreeBoundary';
import useThreeCapability from '../three/useThreeCapability';
import ApplyButton from './ApplyButton';
import HeroCosmosCanvas from './HeroCosmosCanvas';
import SectionHeading from './SectionHeading';
import SectionShell from './SectionShell';
import { Sequence, SequenceItem } from './Sequence';

const HeroStarfield = lazy(() => import('../three/HeroStarfield'));

const KEY_PHRASES = [
  '六路召回',
  '五层记忆',
  '技能越用越准',
  '每条改动都有账',
];

export default function BeidouHero() {
  const { enabled, markFailed } = useThreeCapability();
  const [threeReady, setThreeReady] = useState(false);
  const handleThreeReady = useCallback(() => setThreeReady(true), []);
  const showCanvas = !enabled || !threeReady;

  useEffect(() => {
    if (!enabled) setThreeReady(false);
  }, [enabled]);

  return (
    <SectionShell
      id="hero"
      labelledBy="beidou-hero-title"
      aura={false}
      className="relative flex min-h-[100svh] overflow-hidden"
      innerClassName="max-w-none w-full -my-[4.64rem] flex flex-col justify-center py-[4.64rem] md:-my-[9.28rem] md:py-[9.28rem]"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full"
        data-three-active="hero"
        data-quality={enabled ? 'full' : 'off'}
        data-fps="0"
        data-draw-calls="0"
      >
        {showCanvas && (
          <HeroCosmosCanvas className="absolute inset-0 h-full w-full" />
        )}
        {enabled && (
          <ThreeBoundary fallback={null} onError={markFailed}>
            <Suspense fallback={null}>
              <HeroStarfield
                className="pointer-events-none absolute inset-0 h-full w-full"
                onReady={handleThreeReady}
                onFailure={markFailed}
              />
            </Suspense>
          </ThreeBoundary>
        )}
      </div>
      <div aria-hidden="true" className="bd-hero-scrim absolute inset-0" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-bd-bg to-transparent"
      />

      <div className="relative max-w-2xl">
        <div className="inline-flex items-center gap-2.5 rounded-full border border-bd-border bg-bd-veil-04 px-3 py-1.5 text-xs text-bd-fg-muted backdrop-blur">
          <span className="size-1.5 rounded-full bg-bd-accent" />
          开源 MIT · 企业级 · 多智能体长期记忆层
        </div>

        <SectionHeading
          id="beidou-hero-title"
          as="h1"
          size="hero"
          className="mt-8"
          title={'给每个 AI 智能体\n一份会生长的\n长期记忆'}
          description="开源企业级多智能体记忆层——可检索、可演化、可审计，可自部署到自己的内网。"
        />

        <Sequence className="mt-6" delay={0.35} stagger={0.07}>
          <SequenceItem variant="fade">
            <p className="max-w-xl text-sm leading-6 text-bd-accent">
              {KEY_PHRASES.map((phrase: string, index: number) => (
                <span key={phrase}>
                  {index > 0 ? ' · ' : ''}
                  <span className="whitespace-nowrap">{phrase}</span>
                </span>
              ))}
            </p>
          </SequenceItem>

          <SequenceItem
            variant="rise"
            className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3"
          >
            <ApplyButton label="快速开始" className="bd-cta-glow h-11 px-6" />
            <UniversalLink
              to={OPEN_SOURCE_REPO}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-sm text-bd-fg-muted transition-colors hover:text-bd-fg"
            >
              <ExternalLink size={14} />
              GitHub 仓库
            </UniversalLink>
          </SequenceItem>

          <SequenceItem variant="rise" className="mt-10 max-w-xl">
            <div className="border-t border-bd-border">
              {heroMetrics.map((metric: BeidouMetric) => (
                <div
                  key={metric.label}
                  className="flex items-baseline justify-between gap-4 border-b border-bd-border py-4"
                >
                  <span className="font-display text-3xl leading-none tabular-nums text-bd-fg md:text-4xl">
                    {metric.value}
                  </span>
                  <span className="text-right">
                    <span className="block text-sm text-bd-fg">
                      {metric.label}
                    </span>
                    <span className="mt-1 block text-xs leading-5 text-bd-fg-muted">
                      {metric.note}
                    </span>
                  </span>
                </div>
              ))}
            </div>
            <p className="mt-4 text-xs leading-5 text-bd-fg-muted">
              {HERO_DATA_NOTE}
            </p>
            <p className="mt-1 text-xs leading-5 text-bd-fg-muted">
              {HERO_BUILD_META}
            </p>
          </SequenceItem>
        </Sequence>
      </div>
    </SectionShell>
  );
}

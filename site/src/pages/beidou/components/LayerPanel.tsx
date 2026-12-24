import { memo } from 'react';
import { motion } from 'framer-motion';
import { CircleAlert, Link2 } from 'lucide-react';

import type { ArchLayer } from '@/data/beidou';
import { DURATION, EASE_OUT } from '../motion';
import TiltPanel from './TiltPanel';

interface LayerPanelProps {
  layer: ArchLayer;
  index: number;
  seen: boolean;
  reduced: boolean;
}

function LayerPanel({ layer, index, seen, reduced }: LayerPanelProps) {
  const visible = reduced || seen;

  return (
    <motion.article
      id={`layer-${layer.id.toLowerCase()}`}
      initial={reduced ? false : { opacity: 0.2 }}
      animate={{ opacity: visible ? 1 : 0.2 }}
      transition={
        reduced
          ? { duration: 0 }
          : {
              duration: DURATION.scene,
              delay: index * 0.07,
              ease: EASE_OUT,
            }
      }
      style={{ transformStyle: 'preserve-3d' }}
      className="relative scroll-mt-24"
    >
      <TiltPanel
        maxTilt={4}
        className="bd-panel relative overflow-hidden rounded-2xl hover:border-bd-accent"
      >
      <span
        aria-hidden="true"
        className="absolute inset-y-0 left-0 w-px bg-gradient-to-b from-bd-accent via-bd-border to-transparent"
      />
      <span
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-bd-border to-transparent"
      />

      <div className="grid gap-6 p-5 md:grid-cols-[190px_1fr] md:gap-10 md:p-8">
        <div>
          <div className="flex items-baseline gap-3">
            <span className="font-display text-2xl font-semibold text-bd-accent md:text-3xl">
              {layer.id}
            </span>
            <span className="font-display text-xs tracking-[0.2em] text-bd-fg-muted">
              {layer.en}
            </span>
          </div>
          <h3 className="mt-2 text-xl font-semibold text-bd-fg md:text-2xl">
            {layer.name}
          </h3>
          <p className="mt-2 text-xs leading-5 text-bd-fg-muted md:text-sm md:leading-6">
            {layer.question}
          </p>
          <div
            aria-hidden="true"
            className="mt-5 hidden items-center gap-2 md:flex"
          >
            <span className="size-1.5 rounded-full bg-bd-accent" />
            <span className="h-px flex-1 bg-gradient-to-r from-bd-border to-transparent" />
          </div>
        </div>

        <div>
          <p className="text-sm leading-7 text-bd-fg-muted md:text-base md:leading-8">
            {layer.summary}
          </p>

          <ul className="mt-5 border-t border-bd-border">
            {layer.items.map((item: string, itemIndex: number) => (
              <li
                key={item}
                className="flex items-baseline gap-3 border-b border-bd-border py-2.5 text-sm text-bd-fg-muted"
              >
                <span className="font-display text-xs tabular-nums text-bd-fg-muted">
                  {String(itemIndex + 1).padStart(2, '0')}
                </span>
                <span className="text-bd-fg">{item}</span>
              </li>
            ))}
          </ul>

          {layer.detailTitle && layer.details && (
            <div className="mt-6">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs leading-5 text-bd-fg-muted">
                  {layer.detailTitle}
                </span>
                <span className="font-display text-xs tracking-[0.16em] text-bd-fg-muted">
                  5 LAYERS
                </span>
              </div>
              <div className="mt-3 grid grid-cols-5 border-y border-bd-border">
                {layer.details.map((detail: string, detailIndex: number) => (
                  <div
                    key={detail}
                    className="flex flex-col items-center gap-1 border-r border-bd-border py-3 last:border-r-0"
                  >
                    <span className="font-display text-base leading-none tabular-nums text-bd-accent">
                      {String(detailIndex + 1).padStart(2, '0')}
                    </span>
                    <span className="text-xs text-bd-fg">{detail}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {layer.note && (
            <div className="mt-5 flex items-start gap-2 border-l border-bd-accent pl-3 text-xs leading-5 text-bd-accent-soft">
              <Link2 size={13} strokeWidth={1.6} className="mt-0.5 shrink-0" />
              <span>{layer.note}</span>
            </div>
          )}

          <div className="mt-5 flex items-start gap-2 border-t border-bd-border pt-4 text-xs leading-5 text-bd-fg-muted">
            <CircleAlert
              size={12}
              strokeWidth={1.7}
              className="mt-0.5 shrink-0 text-bd-accent"
            />
            <span>{layer.failure}</span>
          </div>
        </div>
      </div>
      </TiltPanel>
    </motion.article>
  );
}

export default memo(LayerPanel);

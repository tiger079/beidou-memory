import { motion, type Variants } from 'framer-motion';

import { cn } from '@/lib/utils';
import { DURATION, EASE_OUT, useMotionTier } from '../motion';

interface SectionHeadingProps {
  id?: string;
  index?: string;
  kicker?: string;
  title: string;
  description?: string;
  className?: string;
  as?: 'h1' | 'h2';
  size?: 'hero' | 'section';
}

const TITLE_SIZE: Record<NonNullable<SectionHeadingProps['size']>, string> = {
  hero: 'text-[2.4rem] leading-[1.1] md:text-[4.2rem]',
  section: 'text-[1.85rem] leading-[1.16] md:text-[3.1rem]',
};

const splitLines = (title: string): string[] =>
  title
    .split('\n')
    .flatMap((block) => {
      const segments: string[] = [];
      let current = '';
      Array.from(block).forEach((character) => {
        current += character;
        if (character === '，') {
          segments.push(current);
          current = '';
        }
      });
      if (current.length > 0) segments.push(current);
      return segments;
    });

export default function SectionHeading({
  id,
  title,
  description,
  className,
  as = 'h2',
  size = 'section',
}: SectionHeadingProps) {
  const reduced = useMotionTier() === 'reduced';
  const lines = splitLines(title);

  const containerVariants: Variants = {
    hidden: {},
    visible: {
      transition: { staggerChildren: reduced ? 0 : 0.09 },
    },
  };

  const lineVariants: Variants = reduced
    ? {
        hidden: { opacity: 0 },
        visible: {
          opacity: 1,
          transition: { duration: 0.18, ease: 'easeOut' },
        },
      }
    : {
        hidden: { y: '108%' },
        visible: {
          y: '0%',
          transition: { duration: DURATION.reveal, ease: EASE_OUT },
        },
      };

  const headingClass = cn(
    'text-pretty font-semibold tracking-tight text-bd-fg',
    TITLE_SIZE[size],
  );

  const linesNode = (
    <motion.span
      className="block"
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount: 0.1 }}
      variants={containerVariants}
    >
      {lines.map((line, lineIndex) => (
        <span
          key={`${line}-${lineIndex}`}
          className="block overflow-hidden pb-[0.1em]"
        >
          <motion.span className="block" variants={lineVariants}>
            {line}
          </motion.span>
        </span>
      ))}
    </motion.span>
  );

  return (
    <div className={cn('relative', className)}>
      {as === 'h1' ? (
        <h1 id={id} className={headingClass}>
          {linesNode}
        </h1>
      ) : (
        <h2 id={id} className={headingClass}>
          {linesNode}
        </h2>
      )}

      {description && (
        <motion.p
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: 12 }}
          whileInView={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={
            reduced
              ? { duration: 0.18, ease: 'easeOut' }
              : {
                  duration: DURATION.scene,
                  delay: 0.12 + lines.length * 0.09,
                  ease: EASE_OUT,
                }
          }
          className="mt-5 max-w-2xl text-balance text-sm leading-7 text-bd-fg-muted md:text-base"
        >
          {description}
        </motion.p>
      )}

      <motion.div
        aria-hidden="true"
        initial={reduced ? { opacity: 0 } : { scaleX: 0, opacity: 0 }}
        whileInView={reduced ? { opacity: 1 } : { scaleX: 1, opacity: 1 }}
        viewport={{ once: true, amount: 0.2 }}
        transition={
          reduced
            ? { duration: 0.18, ease: 'easeOut' }
            : {
                duration: DURATION.reveal,
                delay: 0.2 + lines.length * 0.09,
                ease: EASE_OUT,
              }
        }
        className="bd-rule mt-8 origin-left"
      />
    </div>
  );
}

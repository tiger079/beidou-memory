import { motion, type Variants } from 'framer-motion';
import type { ReactNode } from 'react';

import { DURATION, EASE_OUT, useMotionTier, type MotionTier } from '../motion';

export type SequenceVariant = 'rise' | 'fade' | 'wipe' | 'none';

interface SequenceProps {
  children: ReactNode;
  className?: string;
  delay?: number;
  stagger?: number;
  amount?: number;
}

interface SequenceItemProps {
  children: ReactNode;
  className?: string;
  variant?: SequenceVariant;
  as?: 'div' | 'li' | 'article';
}

const buildVariants = (
  variant: SequenceVariant,
  tier: MotionTier,
): Variants => {
  if (variant === 'none') {
    return { hidden: {}, visible: {} };
  }
  if (tier === 'reduced') {
    return {
      hidden: { opacity: 0 },
      visible: {
        opacity: 1,
        transition: { duration: 0.18, ease: 'easeOut' },
      },
    };
  }
  if (variant === 'fade') {
    return {
      hidden: { opacity: 0 },
      visible: {
        opacity: 1,
        transition: { duration: DURATION.scene, ease: EASE_OUT },
      },
    };
  }
  if (variant === 'wipe') {
    return {
      hidden: { opacity: 0, clipPath: 'inset(0 0 100% 0)' },
      visible: {
        opacity: 1,
        clipPath: 'inset(0 0 0 0)',
        transition: { duration: DURATION.reveal, ease: EASE_OUT },
      },
    };
  }
  return {
    hidden: { opacity: 0, y: 18 },
    visible: {
      opacity: 1,
      y: 0,
      transition: { duration: DURATION.scene, ease: EASE_OUT },
    },
  };
};

export function Sequence({
  children,
  className,
  delay = 0,
  stagger = 0.05,
  amount = 0,
}: SequenceProps) {
  const tier = useMotionTier();
  const container: Variants = {
    hidden: {},
    visible: {
      transition: {
        delayChildren: tier === 'reduced' ? 0 : delay,
        staggerChildren: tier === 'reduced' ? 0 : stagger,
      },
    },
  };

  return (
    <motion.div
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount, margin: '0px 0px -8% 0px' }}
      variants={container}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function SequenceItem({
  children,
  className,
  variant = 'rise',
  as = 'div',
}: SequenceItemProps) {
  const tier = useMotionTier();
  const variants = buildVariants(variant, tier);

  if (as === 'li') {
    return (
      <motion.li variants={variants} className={className}>
        {children}
      </motion.li>
    );
  }
  if (as === 'article') {
    return (
      <motion.article variants={variants} className={className}>
        {children}
      </motion.article>
    );
  }
  return (
    <motion.div variants={variants} className={className}>
      {children}
    </motion.div>
  );
}

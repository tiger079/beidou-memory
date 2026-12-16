import type { CSSProperties } from 'react';

/**
 * 逐字入场（定稿 `charIn`：blur(6px)→0 + translateY(.32em) + rotate(2deg)，900ms / 45ms 步进）
 *
 * 动画本身在 `index.css` 的 `.bd-char` 上；关闭时由 `html[data-motion="off"]`
 * 把它压回终态（opacity 1 / 无位移 / 无模糊），不会停在透明。
 */
export interface SplitTextProps {
  text: string;
  className?: string;
}

export const SplitText = ({ text, className }: SplitTextProps) => (
  <span className={className} aria-label={text}>
    <span aria-hidden>
      {Array.from(text).map((char, index) => (
        <span
          key={`${char}-${index}`}
          className="bd-char"
          style={{ '--bd-i': index } as CSSProperties}
        >
          {char === ' ' ? '\u00A0' : char}
        </span>
      ))}
    </span>
  </span>
);

export default SplitText;

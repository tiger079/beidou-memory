import { useEffect, useRef, useState, type RefObject } from 'react';

export const useVisible = <T extends HTMLElement>(
  initialVisible: boolean = true,
): [
  RefObject<T | null>,
  boolean,
] => {
  const ref = useRef<T | null>(null);
  const [visible, setVisible] = useState<boolean>(initialVisible);

  useEffect(() => {
    const el: T | null = ref.current;
    if (!el) {
      return;
    }
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries: IntersectionObserverEntry[]) => {
        const entry: IntersectionObserverEntry | undefined = entries[0];
        if (entry) {
          setVisible(entry.isIntersecting);
        }
      },
      { threshold: 0.05 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return [ref, visible];
};

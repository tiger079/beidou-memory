import { useEffect, type RefObject } from 'react';

export default function useSectionScrollReveal(
  scopeRef: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    const scope = scopeRef.current;
    if (!scope) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (!('IntersectionObserver' in window)) return;

    const prepared: HTMLElement[] = [];
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add('is-revealed');
          observer.unobserve(entry.target);
        });
      },
      { threshold: 0.1, rootMargin: '0px 0px -10% 0px' },
    );

    const revealPassed = () => {
      prepared.forEach((section) => {
        if (section.getBoundingClientRect().top >= window.innerHeight * 0.9) {
          return;
        }
        section.classList.add('is-revealed');
        observer.unobserve(section);
      });
    };

    scope.querySelectorAll<HTMLElement>('section[id]').forEach((section) => {
      const rect = section.getBoundingClientRect();
      if (rect.top <= window.innerHeight * 0.9) return;
      section.classList.add('section-reveal');
      prepared.push(section);
      observer.observe(section);
    });

    window.addEventListener('scroll', revealPassed, { passive: true });

    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', revealPassed);
      prepared.forEach((section) => {
        section.classList.remove('section-reveal', 'is-revealed');
      });
    };
  }, [scopeRef]);
}

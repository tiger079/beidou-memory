import { useEffect } from 'react';

interface AuditSample {
  property: string;
  value: string;
  tag: string;
  className: string;
  text: string;
}

interface DesignAuditResult {
  tokens: Record<string, string>;
  nonToken: {
    count: number;
    samples: AuditSample[];
  };
  chineseSmall: {
    count: number;
    samples: AuditSample[];
  };
  sectionPadding: {
    sections: { id: string; top: number; bottom: number }[];
    unique: string[];
    pass: boolean;
  };
  accentVariants: {
    values: string[];
    count: number;
    pass: boolean;
  };
  counts: {
    elements: number;
    sections: number;
  };
  pass: boolean;
  generatedAt: string;
}

const CJK = /[\u3400-\u9fff]/;
const WHITE = 'rgb(255, 255, 255)';
const TOKEN_NAMES = {
  bg: '--bd-bg',
  surface: '--bd-surface',
  border: '--bd-border',
  fg: '--bd-fg',
  fgMuted: '--bd-fg-muted',
  accent: '--bd-accent',
  accentSoft: '--bd-accent-soft',
  cool: '--bd-cool',
  coolSoft: '--bd-cool-soft',
  white: '--bd-white',
  veil04: '--bd-veil-04',
  veil08: '--bd-veil-08',
  veil16: '--bd-veil-16',
  veil24: '--bd-veil-24',
} as const;

function normalizeColor(value: string): string {
  const probe = document.createElement('span');
  probe.style.color = value;
  probe.style.display = 'none';
  document.body.appendChild(probe);
  const normalized = getComputedStyle(probe).color;
  probe.remove();
  return normalized;
}

function readTokens(): Record<string, string> {
  const styles = getComputedStyle(document.documentElement);
  return Object.fromEntries(
    Object.entries(TOKEN_NAMES).map(([key, token]) => [
      key,
      normalizeColor(styles.getPropertyValue(token).trim()),
    ]),
  );
}

function isVisible(element: Element): boolean {
  const styles = getComputedStyle(element);
  if (styles.display === 'none' || styles.visibility === 'hidden') {
    return false;
  }
  return element.getClientRects().length > 0;
}

function hasVisibleBorder(styles: CSSStyleDeclaration): boolean {
  return (
    parseFloat(styles.borderTopWidth) > 0 ||
    parseFloat(styles.borderRightWidth) > 0 ||
    parseFloat(styles.borderBottomWidth) > 0 ||
    parseFloat(styles.borderLeftWidth) > 0
  );
}

function describe(element: Element, text: string): string {
  return `${element.tagName.toLowerCase()} ${text.replace(/\s+/g, ' ').slice(0, 48)}`.trim();
}

function isAccentLike(value: string): boolean {
  const match = value.match(
    /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*[\d.]+)?\)$/,
  );
  if (!match) return false;
  const red = Number(match[1]);
  const green = Number(match[2]);
  const blue = Number(match[3]);
  return (
    red >= 170 &&
    green >= 100 &&
    green < red &&
    blue < green &&
    red - blue > 50
  );
}

function collectAudit(): DesignAuditResult {
  const tokens = readTokens();
  const allowedText = new Set([
    tokens.bg,
    tokens.fg,
    tokens.fgMuted,
    tokens.accent,
    tokens.accentSoft,
    tokens.cool,
    tokens.coolSoft,
    'rgba(0, 0, 0, 0)',
  ]);
  const allowedBackground = new Set([
    tokens.bg,
    tokens.surface,
    tokens.fg,
    tokens.fgMuted,
    tokens.accent,
    tokens.accentSoft,
    tokens.cool,
    tokens.coolSoft,
    tokens.border,
    tokens.veil04,
    tokens.veil08,
    tokens.veil16,
    tokens.veil24,
    'rgba(0, 0, 0, 0)',
  ]);
  const allowedBorder = new Set([
    tokens.border,
    tokens.accent,
    tokens.cool,
    'rgba(0, 0, 0, 0)',
  ]);
  const allowedFill = new Set([
    tokens.bg,
    tokens.surface,
    tokens.fg,
    tokens.fgMuted,
    tokens.accent,
    tokens.accentSoft,
    tokens.cool,
    tokens.coolSoft,
    tokens.border,
    'none',
  ]);

  const nonToken: AuditSample[] = [];
  const accentValues = new Set<string>();
  const elements = Array.from(document.body.querySelectorAll('*'));
  let checkedElements = 0;

  const addNonToken = (
    element: Element,
    property: string,
    value: string,
    text: string,
  ) => {
    if (nonToken.length >= 20) return;
    nonToken.push({
      property,
      value,
      tag: element.tagName.toLowerCase(),
      className:
        typeof element.className === 'string'
          ? element.className.slice(0, 120)
          : '',
      text: describe(element, text),
    });
  };

  elements.forEach((element) => {
    if (!isVisible(element)) return;
        checkedElements += 1;
    const styles = getComputedStyle(element);
    const text = element.textContent ?? '';

    if (
      !allowedText.has(styles.color) &&
      !(styles.color === tokens.white && element.closest('[data-bd-white]'))
    ) {
      addNonToken(element, 'color', styles.color, text);
    }
    if (isAccentLike(styles.color)) accentValues.add(styles.color);

    if (
      styles.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
      !allowedBackground.has(styles.backgroundColor)
    ) {
      addNonToken(element, 'background-color', styles.backgroundColor, text);
    }
    if (isAccentLike(styles.backgroundColor)) {
      accentValues.add(styles.backgroundColor);
    }

    if (hasVisibleBorder(styles)) {
      const borderColor = styles.borderTopColor;
      if (!allowedBorder.has(borderColor)) {
        addNonToken(element, 'border-color', borderColor, text);
      }
      if (isAccentLike(borderColor)) accentValues.add(borderColor);
    }

    const fill = element.getAttribute('fill');
    if (
      fill &&
      fill !== 'none' &&
      fill !== 'currentColor' &&
      !fill.startsWith('url(')
    ) {
      if (!allowedFill.has(styles.fill)) {
        addNonToken(element, 'fill', styles.fill, text);
      }
      if (isAccentLike(styles.fill)) accentValues.add(styles.fill);
    }

    const stroke = element.getAttribute('stroke');
    if (
      stroke &&
      stroke !== 'none' &&
      stroke !== 'currentColor' &&
      !stroke.startsWith('url(')
    ) {
      if (!allowedFill.has(styles.stroke)) {
        addNonToken(element, 'stroke', styles.stroke, text);
      }
      if (isAccentLike(styles.stroke)) accentValues.add(styles.stroke);
    }
  });

  const chineseSmall: AuditSample[] = [];
  const walker = document.createTreeWalker(
    document.body,
    NodeFilter.SHOW_TEXT,
  );
  let node = walker.nextNode();
  while (node) {
    const text = node.textContent?.trim() ?? '';
    const parent = node.parentElement;
    if (text && parent && CJK.test(text) && isVisible(parent)) {
      const fontSize = parseFloat(getComputedStyle(parent).fontSize);
      if (fontSize < 12 && chineseSmall.length < 20) {
        chineseSmall.push({
          property: 'font-size',
          value: `${fontSize}px`,
          tag: parent.tagName.toLowerCase(),
          className:
            typeof parent.className === 'string'
              ? parent.className.slice(0, 120)
              : '',
          text: describe(parent, text),
        });
      }
    }
    node = walker.nextNode();
  }

  const sections = Array.from(
    document.querySelectorAll<HTMLElement>('section[id]'),
  ).map((section) => {
    const styles = getComputedStyle(section);
    return {
      id: section.id,
      top: Number.parseFloat(styles.paddingTop),
      bottom: Number.parseFloat(styles.paddingBottom),
    };
  });
  const uniquePadding = [
    ...new Set(sections.map((section) => `${section.top}/${section.bottom}`)),
  ];
  const paddingPass =
    sections.length > 0 &&
    uniquePadding.length === 1 &&
    Math.abs(sections[0].top - sections[0].bottom) < 0.5;

  const accentList = [...accentValues];
  const accentPass = accentList.length > 0 && accentList.length <= 2;
  const nonTokenPass = nonToken.length === 0;
  const chinesePass = chineseSmall.length === 0;

  return {
    tokens,
    nonToken: {
      count: nonToken.length,
      samples: nonToken,
    },
    chineseSmall: {
      count: chineseSmall.length,
      samples: chineseSmall,
    },
    sectionPadding: {
      sections,
      unique: uniquePadding,
      pass: paddingPass,
    },
    accentVariants: {
      values: accentList,
      count: accentList.length,
      pass: accentPass,
    },
    counts: {
      elements: checkedElements,
      sections: sections.length,
    },
    pass: nonTokenPass && chinesePass && paddingPass && accentPass,
    generatedAt: new Date().toISOString(),
  };
}

export function useDesignAudit() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('designAudit') !== '1') return;

    let cancelled = false;
    const run = () => {
      if (cancelled) return;
      try {
        const result = collectAudit();
        document.documentElement.setAttribute(
          'data-design-audit',
          JSON.stringify(result),
        );
        publishSummary(result);
      } catch (error) {
        document.documentElement.setAttribute(
          'data-design-audit',
          JSON.stringify({
            pass: false,
            error: error instanceof Error ? error.message : String(error),
          }),
        );
      }
    };

    const timer = window.setTimeout(run, 1200);
    const onLoad = () => window.setTimeout(run, 600);
    window.addEventListener('load', onLoad, { once: true });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener('load', onLoad);
    };
  }, []);
}

function publishSummary(result: DesignAuditResult) {
  document.getElementById('design-audit-output')?.remove();
  const panel = document.createElement('pre');
  panel.id = 'design-audit-output';
  panel.dataset.pass = String(result.pass);
  panel.style.cssText = [
    'position:fixed',
    'inset:0',
    'z-index:2147483647',
    'overflow:auto',
    'background:var(--bd-bg)',
    'color:var(--bd-fg)',
    'font:13px/1.55 ui-monospace, SFMono-Regular, Menlo, monospace',
    'padding:24px',
    'white-space:pre-wrap',
  ].join(';');
  panel.textContent = JSON.stringify(
    {
      pass: result.pass,
      counts: result.counts,
      nonToken: {
        count: result.nonToken.count,
        samples: result.nonToken.samples.slice(0, 4),
      },
      sectionPadding: {
        pass: result.sectionPadding.pass,
        unique: result.sectionPadding.unique,
        count: result.sectionPadding.sections.length,
        ids: result.sectionPadding.sections.map((section) => section.id),
      },
      accentVariants: result.accentVariants,
      chineseSmall: {
        count: result.chineseSmall.count,
        samples: result.chineseSmall.samples.slice(0, 2),
      },
      tokens: result.tokens,
    },
    null,
    2,
  );
  document.body.appendChild(panel);
}

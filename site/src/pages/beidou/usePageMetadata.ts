import { useEffect } from 'react';

import { resolveAppUrl } from '@/shims/toolkit';

const PAGE_TITLE = '北斗 · 开源企业级多智能体长期记忆层';
const PAGE_DESCRIPTION =
  '开源 MIT、可自部署的企业级多智能体长期记忆层：六路召回 · 技能卡 · 信念账本 · 一智能体一库 · 原生 MCP。';

type MetaAttribute = 'name' | 'property';

interface MetaDefinition {
  attribute: MetaAttribute;
  key: string;
  value: string;
}

function upsertMeta(attribute: MetaAttribute, key: string, value: string) {
  let element = document.head.querySelector<HTMLMetaElement>(
    `meta[${attribute}="${key}"]`,
  );

  if (!element) {
    element = document.createElement('meta');
    element.setAttribute(attribute, key);
    document.head.appendChild(element);
  }

  element.setAttribute('content', value);
}

function upsertLink(href: string) {
  let element = document.head.querySelector<HTMLLinkElement>(
    'link[rel="canonical"]',
  );
  if (!element) {
    element = document.createElement('link');
    element.rel = 'canonical';
    document.head.appendChild(element);
  }
  element.href = href;
}

export default function usePageMetadata() {
  useEffect(() => {
    const PAGE_URL = resolveAppUrl('/');
    const definitions: MetaDefinition[] = [
      { attribute: 'name', key: 'description', value: PAGE_DESCRIPTION },
      { attribute: 'property', key: 'og:title', value: PAGE_TITLE },
      { attribute: 'property', key: 'og:description', value: PAGE_DESCRIPTION },
      { attribute: 'property', key: 'og:type', value: 'website' },
      { attribute: 'property', key: 'og:url', value: PAGE_URL },
      { attribute: 'property', key: 'og:locale', value: 'zh_CN' },
      { attribute: 'property', key: 'og:site_name', value: '北斗 · 记忆中枢' },
      {
        attribute: 'property',
        key: 'og:image',
        value: resolveAppUrl('/og-beidou.png'),
      },
      { attribute: 'property', key: 'og:image:type', value: 'image/png' },
      { attribute: 'property', key: 'og:image:width', value: '1200' },
      { attribute: 'property', key: 'og:image:height', value: '630' },
      { attribute: 'property', key: 'og:image:alt', value: PAGE_TITLE },
    ];

    const applyMetadata = () => {
      document.title = PAGE_TITLE;
      definitions.forEach((definition) => {
        upsertMeta(definition.attribute, definition.key, definition.value);
      });
      upsertLink(PAGE_URL);
    };

    applyMetadata();

    const metadataIsCurrent = () =>
      document.title === PAGE_TITLE &&
      definitions.every((definition) => {
        const element = document.head.querySelector<HTMLMetaElement>(
          `meta[${definition.attribute}="${definition.key}"]`,
        );
        return element?.getAttribute('content') === definition.value;
      }) &&
      document.head
        .querySelector<HTMLLinkElement>('link[rel="canonical"]')
        ?.href === PAGE_URL;

    const ensureMetadata = () => {
      if (!metadataIsCurrent()) applyMetadata();
    };

    const observer = new MutationObserver(ensureMetadata);
    observer.observe(document.head, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['content'],
    });

    let retryTimer: number | undefined;
    const scheduleApply = () => {
      if (retryTimer) window.clearTimeout(retryTimer);
      retryTimer = window.setTimeout(ensureMetadata, 0);
    };

    const firstRetry = window.setTimeout(ensureMetadata, 0);
    const secondRetry = window.setTimeout(ensureMetadata, 400);

    return () => {
      observer.disconnect();
      window.clearTimeout(firstRetry);
      window.clearTimeout(secondRetry);
      if (retryTimer) window.clearTimeout(retryTimer);
    };
  }, []);
}

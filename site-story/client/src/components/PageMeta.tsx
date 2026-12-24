import React, { useEffect } from 'react';
import { useLanguage } from '@client/src/i18n/LanguageContext';
import type { Localized } from '@client/src/i18n/lang';

declare global {
  interface Window {
    __BASENAME__?: string;
  }
}

interface PageMetaCopy {
  title: string;
  description: string;
  imageAlt: string;
  image: string;
  locale: string;
}

const metaCopy: Localized<PageMetaCopy> = {
  zh: {
    title: '北斗记忆 Beidou Memory · 给智能体一份会生长的长期记忆',
    description:
      '你的智能体不该每次都从零认识你。北斗记忆给它一份会生长的长期记忆：五层记忆、六路召回、技能卡、信念账本，一条命令自部署。',
    imageAlt:
      '鲸鱼娘设定图：蓝渐变长发、女仆装、大鲸尾，张开双手的全身立绘站在右侧，头像是左侧圆形头像',
    image: 'og-image.jpg',
    locale: 'zh_CN',
  },
  en: {
    title: 'Beidou Memory · Long-term memory that grows with your agent',
    description:
      'Your agent shouldn’t have to meet you from scratch every time. Give it a memory that grows — five memory layers, six recall lanes, skill cards and a belief ledger, self-hosted with one command.',
    imageAlt:
      'Whale Girl character sheet: long blue-gradient hair, maid outfit and big whale tail — full-body art with open arms on the right, round portrait on the left',
    image: 'og-image-en.jpg',
    locale: 'en_US',
  },
};

const setMeta = (attr: 'name' | 'property', key: string, content: string): void => {
  let el: HTMLMetaElement | null = document.head.querySelector<HTMLMetaElement>(
    `meta[${attr}="${key}"]`,
  );
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
};

const resolveBasePath = (): string => {
  const base: string = window.__BASENAME__ ?? '/';
  return base.endsWith('/') ? base : `${base}/`;
};

const resolveOgImageUrl = (file: string): string =>
  `${window.location.origin}${resolveBasePath()}${file}`;

const ensureFavicon = (): void => {
  let link: HTMLLinkElement | null = document.head.querySelector<HTMLLinkElement>(
    'link[rel~="icon"]',
  );
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'icon');
    document.head.appendChild(link);
  }
  link.setAttribute('type', 'image/png');
  link.setAttribute('href', `${resolveBasePath()}favicon.png`);
};

const PageMeta: React.FC = () => {
  const { lang } = useLanguage();

  useEffect(() => {
    const m: PageMetaCopy = metaCopy[lang];
    const imageUrl: string = resolveOgImageUrl(m.image);
    document.title = m.title;
    ensureFavicon();
    setMeta('name', 'description', m.description);
    setMeta('property', 'og:title', m.title);
    setMeta('property', 'og:description', m.description);
    setMeta('property', 'og:image', imageUrl);
    setMeta('property', 'og:image:width', '1200');
    setMeta('property', 'og:image:height', '630');
    setMeta('property', 'og:image:alt', m.imageAlt);
    setMeta('property', 'og:locale', m.locale);
    setMeta('name', 'twitter:title', m.title);
    setMeta('name', 'twitter:description', m.description);
    setMeta('name', 'twitter:image', imageUrl);
  }, [lang]);

  return null;
};

export default PageMeta;

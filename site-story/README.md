# 北斗介绍页 · 故事版（静态站 · GitHub Pages）

给非技术读者看的介绍页：线上 <https://tiger079.github.io/beidou-memory/story/>。

> 技术版在 [`site/`](../site/README.md)，线上：<https://tiger079.github.io/beidou-memory/>。

## 结构

- `client/src/pages/landing/sections/` — 各章节（首屏 / 痛点 / 小剧场 / 人设预设 / 五层记忆 / 六路召回 / 技能卡 / 信念账本 / 隔离 / 自部署 / 怎么开始）
- `client/src/pages/landing/copy/` — 中英文案数据
- `client/src/components/` — Layout、PageMeta、鲸鱼娘吉祥物与动画组件
- `client/src/i18n/` — 中英切换
- `client/src/assets/` — 字体（像素体）与吉祥物精灵图
- `client/src/shims/toolkit.tsx` — 轻量内部组件（链接 / 日志 / URL 解析）

## 构建

```bash
cd site-story
npm install
npm run build        # 输出 dist/，base 默认 /beidou-memory/story/
npm run preview
```

改部署路径：`SITE_BASE=/ npm run build`。

## 部署

`npm run build` 后把 `dist/` 的内容复制到 `gh-pages` 分支的 `story/` 子目录（与技术版共用一个 `gh-pages` 分支）。

## 说明

- `index.html` 里 `%BASE_URL%` 由 Vite 注入；同时写入 `window.__BASENAME__`，`PageMeta` 用它拼 og:image 与 favicon 路径。
- 角色/吉祥物素材的授权信息见页面内 `CHARACTER_ATTRIBUTION_ZH`。

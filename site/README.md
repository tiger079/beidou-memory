# 北斗介绍页 · 技术版（静态站 · GitHub Pages）

「北斗 · 记忆中枢」技术版介绍页的静态源码，线上地址：<https://tiger079.github.io/beidou-memory/>。

> 给非技术读者的「故事版」在仓库的 [`site-story/`](../site-story/README.md)，线上：<https://tiger079.github.io/beidou-memory/story/>。

## 结构

- `src/pages/beidou/` — 各节页面组件（Hero / 差异 / 定位 / 架构 / 写入 / 召回 / 星座 / 教训 / 反思 / 可信 / 安全 / 接入 / 数据）
- `src/data/beidou.ts` — 各节文案、指标、时间线等数据
- `src/components/` — 品牌标（BeidouMark）、导航（BrandHeader / Layout）、UI 小组件
- `src/styles/` — 设计 token 与 tailwind 主题
- `src/shims/toolkit.tsx` — 轻量内部组件（链接 / 日志 / URL 解析）

## 构建

```bash
cd site
npm install
npm run build        # 输出 dist/，默认 base=/beidou-memory/
npm run preview      # 本地预览
```

改部署路径：`SITE_BASE=/ npm run build`（自定义域名或根路径时用 `/`）。

## 部署（GitHub Pages）

把 `dist/` 的内容推到 `gh-pages` 分支根目录（另一页 `site-story` 的 dist 放在 `story/` 子目录），仓库 Settings → Pages 选 `gh-pages` / root。`gh-pages` 里保留 `.nojekyll`。

- 两页互链：技术版顶部导航「故事版」→ `./story/`；故事版导航「技术版」→ `../`
- 页面是纯静态：无后端、无外链资源

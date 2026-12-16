/**
 * 构建期注入页面标题。
 *
 * `client/index.html` 是平台保护文件（不得修改），其中的 `<title>托管平台</title>`
 * 是模板名而非产品名；自部署与预览都应显示产品名。因此在这里替换 `<title>`
 * 内容，而不是改保护文件。
 *
 * 取值：环境变量 `APP_TITLE`（Docker 构建参数同名）→ 缺省「北斗」。
 *
 * **必须是 .mjs**（v1.56.1）：vite 配置由打包器加载，`.ts` 文件在没有
 * `"type": "module"` 的包里会被按 CJS 解析，`import`/`export` 直接报
 * 「ESM syntax in a file loaded as CommonJS」。导出包同样没有 type 字段，
 * 换成 .ts 的副本或改扩展名都不行——扩展名必须是 .mjs，且文件内不能有 TS 语法。
 */
const DEFAULT_TITLE = '北斗';

/** @param {string} value */
function escapeHtml(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** @returns {import('vite').Plugin} */
export function appTitlePlugin() {
  const configured = (process.env.APP_TITLE ?? '').trim();
  const title = configured.length > 0 ? configured : DEFAULT_TITLE;
  return {
    name: 'app-title',
    /** @param {string} html */
    transformIndexHtml(html) {
      if (!/<title>[\s\S]*?<\/title>/i.test(html)) return html;
      return html.replace(
        /<title>[\s\S]*?<\/title>/i,
        `<title>${escapeHtml(title)}</title>`,
      );
    },
  };
}

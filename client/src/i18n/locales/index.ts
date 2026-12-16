type LocaleModule = { default: Record<string, unknown> };

const zhModules = import.meta.glob('./zh-CN/*.ts', { eager: true }) as Record<
  string,
  LocaleModule
>;
const enModules = import.meta.glob('./en/*.ts', { eager: true }) as Record<
  string,
  LocaleModule
>;

function collect(
  modules: Record<string, LocaleModule>,
): Record<string, Record<string, unknown>> {
  const bundles: Record<string, Record<string, unknown>> = {};
  for (const [path, mod] of Object.entries(modules)) {
    const name = path.split('/').pop()?.replace(/\.ts$/u, '') ?? '';
    if (name) bundles[name] = mod.default;
  }
  return bundles;
}

export const resources = {
  'zh-CN': collect(zhModules),
  en: collect(enModules),
};

/**
 * 关键词搜索的 LIKE/ILIKE 模式构造：转义用户输入中的 % _ \，
 * 避免用户输入通配符导致全库命中。
 */
export function containsPattern(keyword: string): string {
  const escaped: string = keyword.trim().replace(/[\\%_]/g, '\\$&');
  return `%${escaped}%`;
}

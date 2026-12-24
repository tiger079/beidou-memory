/**
 * 名称 union-find 聚类（纯函数）：
 * 两两满足 predicate 的名称并入同一簇，簇 canonical 取「最短 → 字典序」最小者。
 * retain 批内新实体归并与控制台实体合并预览共用同一实现（canonical 选取规则必须一致）。
 */
export function clusterNamesBy(
  names: string[],
  predicate: (a: string, b: string) => boolean,
): Map<string, string> {
  const parent = new Map<string, string>(names.map((n: string) => [n, n]));
  const find = (n: string): string => {
    let root = n;
    while (parent.get(root) !== root) root = parent.get(root) ?? root;
    parent.set(n, root);
    return root;
  };
  for (let i = 0; i < names.length; i += 1) {
    for (let j = i + 1; j < names.length; j += 1) {
      const a: string = names[i];
      const b: string = names[j];
      if (find(a) === find(b)) continue;
      if (!predicate(a, b)) continue;
      const members: string[] = names.filter(
        (n: string) => find(n) === find(a) || find(n) === find(b),
      );
      const canonical = [...members].sort(
        (x: string, y: string) => x.length - y.length || x.localeCompare(y),
      )[0];
      for (const m of members) parent.set(m, canonical);
    }
  }
  const canonicalByName = new Map<string, string>();
  for (const name of names) canonicalByName.set(name, find(name));
  return canonicalByName;
}

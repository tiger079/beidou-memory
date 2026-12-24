/**
 * 修复动作的结构化错误：`code` 给机器（页面/脚本判断），`hint` 给人（照做即可）。
 *
 * 放在这里而不是 `setup-fix.error.ts` 之外的任何位置：SQL 层、执行器、动作层
 * 都要抛同一个类型，抛别的类型会被归一成 `fix_failed` 并只显示原始 message。
 */
export class SetupActionError extends Error {
  readonly code: string;
  readonly hint: string | null;

  constructor(code: string, message: string, hint: string | null = null) {
    super(message);
    this.name = 'SetupActionError';
    this.code = code;
    this.hint = hint;
  }
}

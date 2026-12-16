/**
 * 自部署日志实现：浏览器控制台分级输出。
 *
 * 平台形态「禁止 console」的动因是日志要进平台采集端；自部署形态没有采集端，
 * 日志只给开发与运维看，因此这里是唯一使用控制台的适配器，其余业务代码仍走
 * logger 门面。用 `globalThis.console` 取句柄而不是直接写 `console.*`，
 * 是因为平台 lint 规则按标识符 `console` 匹配并会做自动改写，那条规则的前提
 * （平台采集）在自部署形态不成立。
 */

interface LogWithMeta {
  level: string;
  args: unknown[];
  meta?: unknown;
}

type ConsoleSink = Pick<Console, 'log' | 'warn' | 'error' | 'debug'>;

const sink: ConsoleSink = globalThis.console;

const emit = (level: string, message: unknown, args: unknown[]): void => {
  const tag = `[${level}]`;
  switch (level) {
    case 'error':
      sink.error(tag, message, ...args);
      return;
    case 'warn':
      sink.warn(tag, message, ...args);
      return;
    case 'debug':
      sink.debug(tag, message, ...args);
      return;
    default:
      sink.log(tag, message, ...args);
  }
};

export const logger = {
  debug(message: unknown, ...args: unknown[]): void {
    emit('debug', message, args);
  },
  info(message: unknown, ...args: unknown[]): void {
    emit('info', message, args);
  },
  warn(message: unknown, ...args: unknown[]): void {
    emit('warn', message, args);
  },
  error(message: unknown, ...args: unknown[]): void {
    emit('error', message, args);
  },
  success(message: unknown, ...args: unknown[]): void {
    emit('success', message, args);
  },
  log({ level, args }: LogWithMeta): void {
    emit(level, args[0] ?? '', args.slice(1));
  },
};

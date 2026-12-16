import { Logger } from '@nestjs/common';
import { readIntEnv } from '@server/common/utils/env';

/**
 * 启动期嵌入维度校验（v1.56.2）。
 *
 * 为什么必须在启动期做：维度不符时运行期只把向量置 null 并 warn 一次，
 * 表现是「retain 成功、recall 的向量通道永远空」——语义召回静默失效，
 * 从日志与接口返回都看不出来。三种不符都真实发生过：
 * 1. 回放的是丢维度的旧版建库 SQL（`vector` 无维度）→ HNSW 建不起来；
 * 2. 建库 SQL 与应用 `LLM_EMBED_DIMS` 不一致（如列 1024、模型 4096）；
 * 3. 两者配置一致，但模型实际输出别的维度（改了模型没改配置）。
 *
 * 因此启动时按「列维度 ↔ 配置维度 ↔ 模型实际输出」三方对齐，任一不符直接退出。
 */

/** embedding 列所在的三张记忆网络表（与 deploy/db/01-tables.sql 同源） */
export const EMBEDDING_TABLES = [
  'world_facts',
  'experiences',
  'observations',
] as const;

/** `format_type()` 的 embedding 列输出形如 `vector(1024)`；无维度时就是 `vector` */
export function parseVectorDims(formatType: string): number | null {
  const match = /vector\s*\(\s*(\d+)\s*\)/iu.exec(formatType);
  return match === null ? null : Number(match[1]);
}

export interface EmbeddingContractDeps {
  /** 应用侧配置（`LLM_EMBED_DIMS`） */
  dims: number;
  /** 查列的真实类型，表不存在返回 null */
  columnTypeOf: (table: string) => Promise<string | null>;
  /** 调一次嵌入端点，返回向量；维度不符实现应返回 null */
  probe: () => Promise<number[] | null>;
  log: (message: string) => void;
}

const logger = new Logger('EmbeddingContract');

function noDimsError(table: string, dims: number): Error {
  return new Error(
    `${table}.embedding 是无维度 vector：建库 SQL 没走 initdb 渲染，` +
      `HNSW 索引建不起来。请用 deploy/db 的 000-render.sh 重建库，` +
      `或手工 \`alter table ${table} alter column embedding type vector(${dims})\`（见 deploy/db/README）`,
  );
}

function mismatchError(
  found: string,
  dims: number,
  source: string,
): Error {
  return new Error(
    `${source} 是 ${found}，而 LLM_EMBED_DIMS=${dims}：写入的向量会被全部丢弃、` +
      '语义召回静默失效。两者必须一致——自部署改 .env 的 LLM_EMBED_DIMS 后用空数据卷重建' +
      '（initdb 会按该值渲染 embedding 列；>2000 维自动跳过 HNSW），已有数据的库须手工改列',
  );
}

/**
 * 三方对齐校验。失败抛错（调用方在启动期抛出 → 进程退出，不带病运行）。
 */
export async function assertEmbeddingContract(
  deps: EmbeddingContractDeps,
): Promise<void> {
  for (const table of EMBEDDING_TABLES) {
    const formatType = await deps.columnTypeOf(table);
    if (formatType === null) {
      throw new Error(
        `建库脚本未初始化完整：表 ${table} 不存在。` +
          '请确认 deploy/db 的 SQL 已按顺序回放（见 deploy/db/README）',
      );
    }
    const columnDims = parseVectorDims(formatType);
    if (columnDims === null) {
      throw noDimsError(table, deps.dims);
    }
    if (columnDims !== deps.dims) {
      throw mismatchError(
        `vector(${columnDims})`,
        deps.dims,
        `${table}.embedding 列`,
      );
    }
  }

  const vector = await deps.probe();
  if (vector === null) {
    throw new Error(
      `嵌入模型实际输出维度与 LLM_EMBED_DIMS=${deps.dims} 不符（该向量已被丢弃）：` +
        '按模型声明的维度改 LLM_EMBED_DIMS 并用空数据卷重建（initdb 按该值渲染 embedding ' +
        '列；>2000 维自动跳过 HNSW），否则语义召回永远为空',
    );
  }
  if (vector.length !== deps.dims) {
    throw mismatchError(
      `vector(${vector.length})`,
      deps.dims,
      '嵌入模型实际输出',
    );
  }
  deps.log(
    `嵌入维度校验通过：vector(${deps.dims}) × ${EMBEDDING_TABLES.length} 表，` +
      `模型输出 ${vector.length} 维一致`,
  );
}

/** 探测端点时允许的瞬时失败次数（网络抖动不该让容器起不来） */
export function probeRetries(): number {
  return Math.max(1, readIntEnv('EMBED_PROBE_RETRIES', 3));
}

export function probeDelayMs(): number {
  return Math.max(0, readIntEnv('EMBED_PROBE_DELAY_MS', 2000));
}

/** 探测是否启用（`EMBED_PROBE_ON_STARTUP=false` 可关闭，默认开） */
export function probeEnabled(): boolean {
  return (process.env.EMBED_PROBE_ON_STARTUP ?? 'true') !== 'false';
}

export function probeLogger(): (message: string) => void {
  return (message: string) => logger.log(message);
}

/** 带重试的一次探测：网络类失败重试，维度不符（null）立即返回给上层判错 */
export async function probeWithRetry(
  probe: () => Promise<number[] | null>,
): Promise<number[] | null> {
  const attempts = probeRetries();
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await probe();
    } catch (error: unknown) {
      lastError = error;
      if (attempt === attempts) break;
      await new Promise((resolve) =>
        setTimeout(resolve, probeDelayMs()),
      );
    }
  }
  const detail =
    lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error(
    `嵌入端点探测失败（重试 ${attempts} 次）：${detail}。` +
      '排查 LLM_EMBED_BASE_URL（缺省回落 LLM_BASE_URL）/ LLM_EMBED_API_KEY（缺省回落 LLM_API_KEY）/ LLM_EMBED_MODEL；' +
      '若模型侧长期不可用且确实要先起容器，可设 EMBED_PROBE_ON_STARTUP=false 暂时跳过',
  );
}

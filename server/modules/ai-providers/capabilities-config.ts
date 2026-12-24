import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';

/**
 * 任务配置读取：server/capabilities/<instanceId>.json 是提示词与模型参数的
 * 唯一事实源——平台插件实例安装用它，openai-compat Provider 渲染提示词也用它，
 * 自部署分支无需再维护第二份提示词。
 */

export interface CapabilityJsonStructureField {
  name: string;
  paramType: string;
  paramDescription: string;
}

export interface CapabilityJsonConfig {
  id: string;
  name?: string;
  formValue: {
    prompt: string;
    jsonStructure?: CapabilityJsonStructureField[];
    modelParams?: { temperature?: number; maxTokens?: number };
    modelID?: string;
  };
}

const logger = new Logger('CapabilitiesConfig');
const cache = new Map<string, CapabilityJsonConfig>();
let resolvedDir: string | null = null;

function resolveCapabilitiesDir(): string {
  if (resolvedDir) return resolvedDir;
  const candidates: string[] = [
    // 构建产物：nest-cli assets 将 capabilities 复制到 dist/server/capabilities
    join(__dirname, '..', '..', 'capabilities'),
    // 源码目录兜底（非标准构建路径时）
    join(process.cwd(), 'server', 'capabilities'),
  ];
  for (const dir of candidates) {
    if (existsSync(dir)) {
      resolvedDir = dir;
      return dir;
    }
  }
  throw new Error(
    `capabilities 配置目录不存在，尝试过：${candidates.join('、')}`,
  );
}

export function getCapabilityConfig(instanceId: string): CapabilityJsonConfig {
  const cached = cache.get(instanceId);
  if (cached) return cached;
  const filePath = join(resolveCapabilitiesDir(), `${instanceId}.json`);
  if (!existsSync(filePath)) {
    throw new Error(`任务配置文件不存在：${filePath}`);
  }
  const raw = readFileSync(filePath, 'utf-8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(
      `任务配置 JSON 解析失败 ${filePath}：${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  const config = parsed as CapabilityJsonConfig;
  if (typeof config?.formValue?.prompt !== 'string') {
    throw new Error(`任务配置缺少 formValue.prompt：${filePath}`);
  }
  cache.set(instanceId, config);
  logger.debug(`已加载任务配置 ${instanceId}`);
  return config;
}

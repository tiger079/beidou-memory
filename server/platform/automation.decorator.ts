import { Injectable, SetMetadata } from '@nestjs/common';

/**
 * 自动化任务装饰器：元数据键与装饰器元数据约定一致，
 * 因此托管形态下平台 AutomationDiscoveryService 仍能发现并注册这些任务；
 * 自部署形态由内置调度器读同一批元数据驱动（见 local-scheduler.service.ts）。
 */

export const AUTOMATION_METADATA_KEY = 'automation:controller';
export const BIND_ACTION_METADATA_KEY = 'automation:action';

export interface AutomationActionMetadata {
  trigger: string;
  actionName?: string;
  actionDesc?: string;
}

export interface BindTriggerOptions {
  actionName?: string;
  actionDesc?: string;
}

/** 已绑定触发器登记表：复刻平台「一个触发器只能绑一个方法」的硬校验 */
const TRIGGER_REGISTRY = new Map<string, string>();

export function getBoundTriggers(): ReadonlyMap<string, string> {
  return TRIGGER_REGISTRY;
}

/**
 * 类装饰器：声明这是一个自动化任务宿主。
 * 与平台实现一致 —— 同时施加 `@Injectable()`，便于直接进 providers。
 */
export const Automation = (): ClassDecorator => {
  const injectable: ClassDecorator = Injectable();
  const marker: ClassDecorator = SetMetadata(AUTOMATION_METADATA_KEY, true);
  return (target) => {
    injectable(target);
    marker(target);
  };
};

/**
 * 方法装饰器：把方法绑定到一个触发器名。
 * 重复绑定直接抛错（与平台同语义），避免静默覆盖。
 */
export const BindTrigger = (
  trigger: string,
  options?: BindTriggerOptions,
): MethodDecorator => {
  return <T>(
    target: object,
    propertyKey: string | symbol,
    descriptor: TypedPropertyDescriptor<T>,
  ): TypedPropertyDescriptor<T> => {
    const className: string = target.constructor.name;
    const methodName: string = String(propertyKey);
    const bound: string | undefined = TRIGGER_REGISTRY.get(trigger);
    if (bound !== undefined && bound !== `${className}.${methodName}`) {
      throw new Error(
        `@BindTrigger 重复绑定：触发器 ${trigger} 已绑定 ${bound}，` +
          `又被 ${className}.${methodName} 绑定。一个触发器只能绑一个方法。`,
      );
    }
    TRIGGER_REGISTRY.set(trigger, `${className}.${methodName}`);
    const metadata: AutomationActionMetadata = {
      trigger,
      actionName: options?.actionName,
      actionDesc: options?.actionDesc,
    };
    SetMetadata(BIND_ACTION_METADATA_KEY, metadata)(
      target,
      propertyKey,
      descriptor,
    );
    return descriptor;
  };
};

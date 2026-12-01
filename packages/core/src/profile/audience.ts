import { AsyncLocalStorage } from 'node:async_hooks';
import type { FieldExtension } from './profile-types.js';

/** 平台四档。与目录库 memberships.role 一致，不是本机 module.rbac 的 id。 */
export const PLATFORM_ROLES = ['viewer', 'clerk', 'admin', 'owner'] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

const WRITER_ROLES = new Set<PlatformRole>(['owner', 'admin', 'clerk']);
const roleStore = new AsyncLocalStorage<{ role: PlatformRole }>();

export function isPlatformRole(value: unknown): value is PlatformRole {
  return value === 'viewer' || value === 'clerk' || value === 'admin' || value === 'owner';
}

/**
 * 只在信任旗标开启、且本次是四档人类角色时进入。
 * 旗标关闭、角色缺失或不是这四档，都不进入——不能把「没有角色」当成 viewer。
 */
export function withPlatformRole<T>(role: string | undefined, run: () => T): T {
  if (process.env.ONE_TRUST_ACTOR_HEADER !== '1' || !isPlatformRole(role)) return run();
  return roleStore.run({ role }, run);
}

/** 本次读模型要按角色隐藏时才有值。对接轮询和 webhook 不进入，这里是 undefined。 */
export function currentPlatformRole(): PlatformRole | undefined {
  if (process.env.ONE_TRUST_ACTOR_HEADER !== '1') return undefined;
  return roleStore.getStore()?.role;
}

/** 合法则返回 undefined。null 是清除。 */
export function audienceVisibleToError(value: unknown): string | undefined {
  if (value === null) return undefined;
  if (!Array.isArray(value) || value.length === 0 || value.some((item) => !isPlatformRole(item))) {
    return 'visibleTo 必须是非空数组，元素只能是 viewer、clerk、admin、owner，或者 null 表示清除';
  }
  if (!value.some((item) => WRITER_ROLES.has(item))) {
    return 'visibleTo 至少要包含 owner、admin、clerk 中的一个，不能只有 viewer';
  }
  return undefined;
}

type AudienceField = Pick<FieldExtension, 'key' | 'visibleTo'>;

function hiddenKeys(extensions: readonly AudienceField[], role: PlatformRole): Set<string> {
  const hidden = new Set<string>();
  for (const field of extensions) {
    const audience = field.visibleTo;
    if (!audience || audience.length === 0) continue;
    if (role === 'owner' || audience.includes(role)) continue;
    hidden.add(field.key);
  }
  return hidden;
}

/** 读模型。不写账。没有四档角色时原样返回。 */
export function redactExtData(
  extData: Record<string, unknown> | undefined,
  extensions: readonly AudienceField[],
): Record<string, unknown> | undefined {
  if (!extData) return extData;
  const role = currentPlatformRole();
  if (!role) return extData;
  const hidden = hiddenKeys(extensions, role);
  if (hidden.size === 0) return extData;
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(extData)) {
    if (!hidden.has(key)) next[key] = value;
  }
  return next;
}

/**
 * 整体替换 extData 时，调用者看不见的键留旧值。
 * 看得见的键（含 owner）按提交值。没有四档角色时不填回。
 */
export function preserveHiddenExtData(
  previous: Record<string, unknown> | undefined,
  submitted: Record<string, unknown>,
  extensions: readonly AudienceField[],
): Record<string, unknown> {
  const role = currentPlatformRole();
  if (!role) return submitted;
  const hidden = hiddenKeys(extensions, role);
  if (hidden.size === 0) return submitted;
  const next: Record<string, unknown> = { ...submitted };
  const prior = previous ?? {};
  for (const key of hidden) {
    if (Object.prototype.hasOwnProperty.call(prior, key)) next[key] = prior[key];
    else delete next[key];
  }
  return next;
}

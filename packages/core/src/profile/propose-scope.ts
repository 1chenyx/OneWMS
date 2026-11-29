/**
 * 对接配置和仓库配置的分界。
 *
 * 路径落在 module.integration 上的补丁（含整模块的启用开关）只归对接。
 * 同一次提议里混着别的配置会被拒绝，这样两边的权限不会互相借道。
 */

export const INTEGRATION_CONFIG_PREFIX = '/modules/module.integration';

export function isIntegrationConfigPath(path: string): boolean {
  return path === INTEGRATION_CONFIG_PREFIX || path.startsWith(`${INTEGRATION_CONFIG_PREFIX}/`);
}

export type PatchAudience = 'integration' | 'config' | 'mixed' | 'empty';

/** 这份补丁该走对接权限还是仓库配置权限。没有 path 的操作先忽略，校验会另外拒绝。 */
export function patchAudience(patch: readonly { path?: unknown }[]): PatchAudience {
  let integration = false;
  let other = false;
  for (const op of patch) {
    const path = typeof op?.path === 'string' ? op.path : '';
    if (!path) continue;
    if (isIntegrationConfigPath(path)) integration = true;
    else other = true;
  }
  if (integration && other) return 'mixed';
  if (integration) return 'integration';
  if (other) return 'config';
  return 'empty';
}

import { currentPlatformRole, preserveHiddenExtData, redactExtData } from '@one/core';
import type { WmsWorkspace } from '../wms.js';

function extensions(ws: WmsWorkspace, entity: string) {
  return ws.profile.getSnapshot().schema.entities[entity]?.extensions ?? [];
}

/** 读响应和工具结果里的 extData。没有四档角色时原样返回。 */
export function redactEntityRecords<T extends { extData?: Record<string, unknown> }>(
  ws: WmsWorkspace,
  entity: string,
  rows: readonly T[],
): T[] {
  if (!currentPlatformRole()) return [...rows];
  const fields = extensions(ws, entity);
  return rows.map((row) => {
    if (!row.extData) return row;
    const extData = redactExtData(row.extData, fields);
    if (extData === row.extData) return row;
    return { ...row, extData: extData ?? {} };
  });
}

/** 整体替换前把调用者看不见的键填回旧值。 */
export function mergeEntityExt(
  ws: WmsWorkspace,
  entity: string,
  previous: Record<string, unknown> | undefined,
  submitted: Record<string, unknown>,
): Record<string, unknown> {
  return preserveHiddenExtData(previous, submitted, extensions(ws, entity));
}

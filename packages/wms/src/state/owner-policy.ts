import type { WmsWorkspace } from '../wms.js';
import { UNASSIGNED_OWNER_ID } from '../events/catalog.js';
import { OwnerArchivedError, OwnerDisabledError, OwnerNotFoundError, OwnerRequiredError } from '../errors.js';
import { QTY_EPS } from './inventory-policy.js';

export { UNASSIGNED_OWNER_ID };

/** 事件和老行缺货主时归到未归属。空串与缺省是同一桶。 */
export function ownerIdOf(value: string | null | undefined): string {
  return typeof value === 'string' && value.length > 0 ? value : UNASSIGNED_OWNER_ID;
}

/** 有货主才写进事件。未归属不带这个键，老事件形状保持不变。 */
export function ownerEventField(ownerId: string | null | undefined): { ownerId: string } | Record<string, never> {
  const id = ownerIdOf(ownerId);
  return id ? { ownerId: id } : {};
}

export function ownerModuleOn(ws: WmsWorkspace): boolean {
  return ws.profile.getSnapshot().modules['module.owner']?.enabled === true;
}

export function orderOwnerId(order: { ownerId?: string }): string {
  return ownerIdOf(order.ownerId);
}

/**
 * 新写入要落到哪个货主。
 * 模块关着：不能带货主编码，库存记在未归属。
 * 模块开着：必须是在用的货主。allowUnassigned 只给「把未归属划进来」用。
 */
export function resolveWriteOwner(
  ws: WmsWorkspace,
  ownerCode: string | undefined,
  opts?: { allowUnassigned?: boolean },
): string {
  const code = typeof ownerCode === 'string' ? ownerCode.trim() : '';
  if (!ownerModuleOn(ws)) {
    if (code) throw new OwnerDisabledError();
    return UNASSIGNED_OWNER_ID;
  }
  if (!code) {
    if (opts?.allowUnassigned) return UNASSIGNED_OWNER_ID;
    throw new OwnerRequiredError();
  }
  const owner = ws.owners.byCode(code);
  if (!owner) throw new OwnerNotFoundError(code);
  if (owner.status === 'archived') throw new OwnerArchivedError(code);
  return owner.id;
}

/**
 * 已经在桶上的货属于谁。
 * 模块关着一律未归属。开着时：传了编码就用那个货主；没传且这个桶只有一个货主，就用那一个。
 */
export function bucketOwnerId(
  ws: WmsWorkspace,
  skuId: string,
  locationId: string,
  batchNo: string,
  ownerCode?: string,
): string {
  const code = typeof ownerCode === 'string' ? ownerCode.trim() : '';
  if (!ownerModuleOn(ws)) {
    if (code) throw new OwnerDisabledError();
    return UNASSIGNED_OWNER_ID;
  }
  if (code) return resolveWriteOwner(ws, code);
  const ids = new Set(
    ws.inventory
      .list()
      .filter(
        (row) =>
          row.skuId === skuId &&
          row.locationId === locationId &&
          row.batchNo === batchNo &&
          row.quantity > QTY_EPS,
      )
      .map((row) => ownerIdOf(row.ownerId)),
  );
  if (ids.size === 1) return [...ids][0]!;
  throw new OwnerRequiredError();
}

import type { ToolContext } from '@one/core';
import type { WmsWorkspace } from '../wms.js';
import { WMS_EVENT_TYPES } from '../events/catalog.js';
import { codeOfLocation, QTY_EPS, quantizeQty } from './inventory-policy.js';
import { orderOwnerId, ownerIdOf } from './owner-policy.js';
import type { OrderRecord } from '../views/order-view.js';

/**
 * 可承诺量（ATP）。
 * 按货主加 SKU：非排除库位上的实物 − 冻结 − 拣货占用 − 已放行但还没扣账、也还没占用的数量。未归属货主是空串，和单货主仓库同一池。
 * 排除库位上的货不进这个池子；行上点名了那个库位时，只看那一桶够不够。
 * 放行本身不写占用。占用仍发生在进入拣货。
 */

/** 已经答应出去、但库存还在、占用也还没记上的状态。 */
const PROMISED = new Set(['released', 'waved', 'picking', 'picked', 'reviewed', 'packed', 'loaded']);

export interface ReleaseGapLine {
  skuCode: string;
  /** 点名了排除库位时才有。池子里的缺口不带库位。 */
  locationCode?: string;
  quantity: number;
  available: number;
  short: number;
}

export interface ReleaseSettings {
  readonly partial: boolean;
  readonly exclude: ReadonlySet<string>;
}

export function releaseEnabled(ws: WmsWorkspace): boolean {
  return ws.profile.getSnapshot().modules['module.release']?.enabled === true;
}

export function readReleaseSettings(ws: WmsWorkspace): ReleaseSettings {
  const settings = ws.profile.getSnapshot().modules['module.release']?.settings;
  const raw = settings?.excludeLocations;
  const exclude = new Set<string>();
  if (Array.isArray(raw)) {
    for (const code of raw) {
      if (typeof code !== 'string' || !code.trim()) continue;
      const loc = ws.locations.byCode(code.trim());
      if (loc) exclude.add(loc.id);
    }
  }
  return { partial: settings?.partialRelease === true, exclude };
}

export function orderPriority(order: OrderRecord): number {
  return order.priority ?? 5;
}

/** 待释放队列：优先级小的在前，同优先级先建的在前。 */
export function pendingReleaseOrders(ws: WmsWorkspace): OrderRecord[] {
  return ws.orders
    .list('out')
    .filter((order) => order.state === 'pending_release')
    .sort((a, b) => {
      const byPriority = orderPriority(a) - orderPriority(b);
      if (byPriority !== 0) return byPriority;
      const byTime = a.createdAt.localeCompare(b.createdAt);
      if (byTime !== 0) return byTime;
      return a.orderNo.localeCompare(b.orderNo);
    });
}

interface Consumption {
  sku: Map<string, number>;
  bucket: Map<string, number>;
}

function skuKey(ownerId: string, skuId: string): string {
  return `${ownerId}\u0000${skuId}`;
}

function bucketKey(ownerId: string, skuId: string, locationId: string, batchNo: string): string {
  return `${ownerId}\u0000${skuId}\u0000${locationId}\u0000${batchNo}`;
}

function add(map: Map<string, number>, key: string, qty: number): void {
  map.set(key, (map.get(key) ?? 0) + qty);
}

/** 这一轮已经决定放行、但事件还没落账的数量。 */
export function emptyConsumption(): Consumption {
  return { sku: new Map(), bucket: new Map() };
}

function poolQty(ws: WmsWorkspace, skuId: string, ownerId: string, exclude: ReadonlySet<string>): number {
  let total = 0;
  for (const row of ws.inventory.list()) {
    if (row.skuId !== skuId || ownerIdOf(row.ownerId) !== ownerId || exclude.has(row.locationId)) continue;
    total += row.quantity;
  }
  return total;
}

function promisedQty(ws: WmsWorkspace, skuId: string, ownerId: string, exclude: ReadonlySet<string>): number {
  let qty = 0;
  for (const order of ws.orders.list('out')) {
    if (orderOwnerId(order) !== ownerId || !PROMISED.has(order.state)) continue;
    if (ws.inventory.movementsByOrder(order.id).some((row) => row.net < -QTY_EPS)) continue;
    if (ws.inventory.listReservations(order.id).length > 0) continue;
    for (const line of ws.orders.lines(order.id)) {
      if (line.skuId !== skuId || exclude.has(line.locationId)) continue;
      qty += line.quantity;
    }
  }
  return qty;
}

function promisedBucket(
  ws: WmsWorkspace,
  skuId: string,
  ownerId: string,
  locationId: string,
  batchNo: string,
): number {
  let qty = 0;
  for (const order of ws.orders.list('out')) {
    if (orderOwnerId(order) !== ownerId || !PROMISED.has(order.state)) continue;
    if (ws.inventory.movementsByOrder(order.id).some((row) => row.net < -QTY_EPS)) continue;
    if (ws.inventory.listReservations(order.id).length > 0) continue;
    for (const line of ws.orders.lines(order.id)) {
      if (line.skuId !== skuId || line.locationId !== locationId || line.batchNo !== batchNo) continue;
      qty += line.quantity;
    }
  }
  return qty;
}

/**
 * 这张单相对当前池子还差多少。
 * 够的行 short 为 0。同一 SKU 的多行在池子里合并成一行。
 */
export function releaseGaps(ws: WmsWorkspace, order: OrderRecord, used: Consumption): ReleaseGapLine[] {
  const { exclude } = readReleaseSettings(ws);
  const ownerId = orderOwnerId(order);
  const lines = ws.orders.lines(order.id);
  const gaps: ReleaseGapLine[] = [];
  const poolNeed = new Map<string, number>();
  for (const line of lines) {
    if (exclude.has(line.locationId)) {
      const onHand = ws.inventory.quantityOf(line.skuId, line.locationId, line.batchNo, ownerId);
      const taken =
        promisedBucket(ws, line.skuId, ownerId, line.locationId, line.batchNo) +
        (used.bucket.get(bucketKey(ownerId, line.skuId, line.locationId, line.batchNo)) ?? 0);
      const available = quantizeQty(onHand - taken);
      const short = quantizeQty(Math.max(0, line.quantity - available));
      gaps.push({
        skuCode: ws.skus.byId(line.skuId)?.skuCode ?? line.skuId,
        locationCode: codeOfLocation(ws, line.locationId),
        quantity: quantizeQty(line.quantity),
        available,
        short,
      });
      continue;
    }
    const key = skuKey(ownerId, line.skuId);
    poolNeed.set(key, (poolNeed.get(key) ?? 0) + line.quantity);
  }
  for (const [key, need] of poolNeed) {
    const skuId = key.slice(ownerId.length + 1);
    const available = quantizeQty(
      poolQty(ws, skuId, ownerId, exclude) -
        ws.inventory.heldOf(skuId, ownerId) -
        ws.inventory.reservedOfSku(skuId, [], ownerId) -
        promisedQty(ws, skuId, ownerId, exclude) -
        (used.sku.get(key) ?? 0),
    );
    const short = quantizeQty(Math.max(0, need - available));
    gaps.push({
      skuCode: ws.skus.byId(skuId)?.skuCode ?? skuId,
      quantity: quantizeQty(need),
      available,
      short,
    });
  }
  return gaps;
}

export function releaseShort(lines: readonly ReleaseGapLine[]): boolean {
  return lines.some((line) => line.short > QTY_EPS);
}

export function shortText(lines: readonly ReleaseGapLine[]): string {
  return lines
    .filter((line) => line.short > QTY_EPS)
    .map((line) => `${line.locationCode ? `${line.skuCode}（${line.locationCode}）` : line.skuCode} 还差 ${line.short}`)
    .join('；');
}

/** 记下这张单占掉的可承诺量，供同一轮后面的单使用。 */
export function consumeRelease(ws: WmsWorkspace, order: OrderRecord, used: Consumption): void {
  const { exclude } = readReleaseSettings(ws);
  const ownerId = orderOwnerId(order);
  for (const line of ws.orders.lines(order.id)) {
    if (exclude.has(line.locationId)) {
      add(used.bucket, bucketKey(ownerId, line.skuId, line.locationId, line.batchNo), line.quantity);
    } else {
      add(used.sku, skuKey(ownerId, line.skuId), line.quantity);
    }
  }
}

/** 模块已关时，把还停在待释放的出库单直接放到已释放。不看可用量。 */
export function flushPendingRelease(ws: WmsWorkspace, ctx: ToolContext): string[] {
  if (releaseEnabled(ws)) return [];
  const pending = pendingReleaseOrders(ws);
  if (pending.length === 0) return [];
  ws.runAtomic(() => {
    for (const order of pending) {
      ctx.appendEvent(WMS_EVENT_TYPES.orderStateChanged, {
        orderId: order.id,
        orderNo: order.orderNo,
        direction: 'out',
        from: 'pending_release',
        to: 'released',
      });
    }
  });
  ws.sync();
  return pending.map((order) => order.orderNo);
}

import type { WmsWorkspace } from '../wms.js';
import type { BatchRecord } from '../views/batch-view.js';

export interface BatchOrderView {
  orderId: string;
  orderNo: string;
  state: string;
  partnerName: string | null;
  binNo: number;
}

/** 按库位 + 商品 + 批次加总。每一份写明放进哪个格口。 */
export interface BatchWalkLine {
  locationCode: string;
  skuCode: string;
  skuName: string;
  unit: string | null;
  batchNo: string;
  quantity: number;
  orders: { orderNo: string; binNo: number; quantity: number }[];
}

export interface BatchDetail extends BatchRecord {
  orders: BatchOrderView[];
  walk: BatchWalkLine[];
}

export interface BatchSummary extends BatchRecord {
  orderNos: string[];
  binCount: number;
}

export function listBatches(ws: WmsWorkspace): BatchSummary[] {
  return ws.batches.list().map((batch) => {
    const orders = ws.batches.orders(batch.id);
    return {
      ...batch,
      orderNos: orders.map((row) => row.orderNo),
      binCount: orders.length,
    };
  });
}

export function getBatch(ws: WmsWorkspace, batchNo: string): BatchDetail | undefined {
  const batch = ws.batches.byNo(batchNo);
  if (!batch) return undefined;
  return presentBatch(ws, batch);
}

function presentBatch(ws: WmsWorkspace, batch: BatchRecord): BatchDetail {
  const slot = new Map(ws.batches.orders(batch.id).map((row) => [row.orderId, row.binNo]));
  const orders: BatchOrderView[] = ws.batches.orders(batch.id).map((row) => {
    const order = ws.orders.byId(row.orderId);
    const partner = order?.partnerId ? ws.partners.byId(order.partnerId) : undefined;
    return {
      orderId: row.orderId,
      orderNo: row.orderNo,
      state: order?.state ?? '（单据不存在）',
      partnerName: partner?.name ?? null,
      binNo: row.binNo,
    };
  });
  return { ...batch, orders, walk: walkOf(ws, orders, slot) };
}

function walkOf(
  ws: WmsWorkspace,
  orders: readonly BatchOrderView[],
  slot: ReadonlyMap<string, number>,
): BatchWalkLine[] {
  const merged = new Map<string, BatchWalkLine>();
  for (const order of orders) {
    if (order.state === 'canceled' || order.state === '（单据不存在）') continue;
    const found = ws.orders.byId(order.orderId);
    if (!found) continue;
    for (const line of ws.orders.lines(found.id)) {
      const sku = ws.skus.byId(line.skuId);
      const locationCode = ws.locations.byId(line.locationId)?.locationCode ?? line.locationId;
      const skuCode = sku?.skuCode ?? line.skuId;
      const key = `${locationCode}\u0000${skuCode}\u0000${line.batchNo}`;
      const part = { orderNo: order.orderNo, binNo: slot.get(order.orderId) ?? order.binNo, quantity: line.quantity };
      const hit = merged.get(key);
      if (hit) {
        hit.quantity += line.quantity;
        hit.orders.push(part);
        continue;
      }
      merged.set(key, {
        locationCode,
        skuCode,
        skuName: sku?.name ?? '',
        unit: sku?.unit ?? null,
        batchNo: line.batchNo,
        quantity: line.quantity,
        orders: [part],
      });
    }
  }
  for (const line of merged.values()) {
    line.orders.sort((a, b) => a.binNo - b.binNo || a.orderNo.localeCompare(b.orderNo));
  }
  return [...merged.values()].sort(
    (a, b) =>
      a.locationCode.localeCompare(b.locationCode) ||
      a.skuCode.localeCompare(b.skuCode) ||
      a.batchNo.localeCompare(b.batchNo),
  );
}

import type { WmsWorkspace } from '../wms.js';
import { readWmsSettings } from '../config/wms-settings.js';
import { bucketLabel, codeOfLocation, isExpired, QTY_EPS, quantizeQty } from './inventory-policy.js';
import { ExpiredBatchError, InsufficientStockError, StockHeldError, StockReservedError } from '../errors.js';
import { assertLooseEnough } from './lpn-policy.js';
import { ownerIdOf } from './owner-policy.js';
import { coverLinesWithPallets, type PalletPiece } from './pallet-pick.js';

/**
 * 出库硬守卫（M21 自 order-tools.ts 提取，行为不变——现有测试兜底）：
 *  1. 过期拦截（M13）：blockExpiredOutbound 开启时，行批次效期（以流水首个
 *     非空登记为准——出库行自身不声明效期）早于今日即拒；
 *  2. 逐桶余量（M11）：行按 (SKU, 库位, 批次) 验余量，不足即拒；
 *  3. 其他单据的拣货占用：桶余量减去别人的占用仍不足则拒；
 *  4. SKU 冻结聚合（M19）：同 SKU 多行先聚合再校验（逐行各自通过而合计
 *     超可用也要拒）；可用量 = 全库位合计余量 − 冻结合计 − 别人的占用。
 * exceptOrderIds 是正在履约的单据，它们自己的占用不算在别人头上。
 * 出库建单、改明细、履约（order-tools 的 create / revise / transition）和拣货关单
 * 都走这里。调整、移库、盘点修正是物理修正通道，不拦。纯校验（不落事件），
 * 拒绝发生在落账前。
 */

export interface OutboundBucketLine {
  readonly skuId: string;
  readonly locationId: string;
  readonly batchNo: string;
  readonly quantity: number;
  /** 货主。缺省未归属。模块关着时库存都在这一桶。 */
  readonly ownerId?: string;
  /** 这次按整托带走的件数。散货校验只看剩下的数量。 */
  readonly lpnCovered?: number;
}

/**
 * 按行验桶余量，可选过期拦截与 SKU 冻结。
 * 出库履约开 expiry+hold；入库冲销只开 hold（过期拦截是履约策略，不挡回冲）。
 */
export function assertOnHand(
  ws: WmsWorkspace,
  lines: readonly OutboundBucketLine[],
  opts: { readonly expiry: boolean; readonly hold: boolean; readonly exceptOrderIds?: readonly string[] },
): void {
  const settings = readWmsSettings(ws);
  const today = new Date().toISOString().slice(0, 10);
  const except = opts.exceptOrderIds ?? [];
  for (const line of lines) {
    if (opts.expiry && settings.blockExpiredOutbound) {
      const expiry = ws.inventory.expiryOfBatch(line.skuId, line.batchNo);
      if (isExpired(expiry, today)) {
        throw new ExpiredBatchError(
          ws.skus.byId(line.skuId)?.skuCode ?? line.skuId,
          line.batchNo,
          expiry,
        );
      }
    }
    const label = bucketLabel(
      ws.skus.byId(line.skuId)?.skuCode ?? line.skuId,
      codeOfLocation(ws, line.locationId),
      line.batchNo,
    );
    const ownerId = ownerIdOf(line.ownerId);
    const onHand = ws.inventory.quantityOf(line.skuId, line.locationId, line.batchNo, ownerId);
    if (onHand + QTY_EPS < line.quantity) {
      throw new InsufficientStockError(label, -line.quantity, onHand);
    }
    const covered = Math.min(line.quantity, Math.max(0, line.lpnCovered ?? 0));
    const looseTake = quantizeQty(line.quantity - covered);
    if (looseTake > QTY_EPS) {
      assertLooseEnough(ws, {
        skuCode: ws.skus.byId(line.skuId)?.skuCode ?? line.skuId,
        skuId: line.skuId,
        locationId: line.locationId,
        locationCode: codeOfLocation(ws, line.locationId),
        batchNo: line.batchNo,
        take: looseTake,
        onHand,
      });
    }
    const reserved = ws.inventory.reservedOf(line.skuId, line.locationId, line.batchNo, except, ownerId);
    if (onHand - reserved + QTY_EPS < line.quantity) {
      throw new StockReservedError(label, line.quantity, onHand, reserved);
    }
  }
  if (!opts.hold) return;
  const needByOwner = new Map<string, { skuId: string; ownerId: string; need: number }>();
  for (const line of lines) {
    const ownerId = ownerIdOf(line.ownerId);
    const key = `${ownerId}\u0000${line.skuId}`;
    const prev = needByOwner.get(key);
    if (prev) prev.need += line.quantity;
    else needByOwner.set(key, { skuId: line.skuId, ownerId, need: line.quantity });
  }
  for (const { skuId, ownerId, need } of needByOwner.values()) {
    const total = ws.inventory.totalOf(skuId, ownerId);
    const held = ws.inventory.heldOf(skuId, ownerId);
    const skuCode = ws.skus.byId(skuId)?.skuCode ?? skuId;
    if (total - held + QTY_EPS < need) {
      throw new StockHeldError(skuCode, need, total, held);
    }
    const reserved = ws.inventory.reservedOfSku(skuId, except, ownerId);
    if (total - held - reserved + QTY_EPS < need) {
      throw new StockReservedError(skuCode, need, total, reserved, held);
    }
  }
}

/**
 * 出库履约守卫：过期拦截 + 逐桶余量 + 占用 + SKU 冻结。
 * wholePallets 时，能整托凑上的数量先从散货校验里摘掉，并返回这些托。
 * 调用方只在真正扣库存时清托。拣货关单用行上已经确认的托，不再在这里重选。
 */
export function assertOutboundBuckets(
  ws: WmsWorkspace,
  lines: readonly OutboundBucketLine[],
  exceptOrderIds: readonly string[] = [],
  opts?: { readonly wholePallets?: boolean },
): PalletPiece[] {
  if (!opts?.wholePallets) {
    assertOnHand(ws, lines, { expiry: true, hold: true, exceptOrderIds });
    return [];
  }
  const covered = coverLinesWithPallets(ws, lines);
  assertOnHand(ws, covered.lines, { expiry: true, hold: true, exceptOrderIds });
  return covered.takes;
}

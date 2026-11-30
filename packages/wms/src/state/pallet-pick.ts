import type { WmsWorkspace } from '../wms.js';
import { LpnDisabledError, LpnNotFoundError, LpnPickError } from '../errors.js';
import { QTY_EPS, quantizeQty, resolveBatch } from './inventory-policy.js';
import { lpnEnabled } from './lpn-policy.js';
import { serialEnabled } from './serial-policy.js';

/** 一个托盘上、某个 SKU 批次的整托件数。按托拣货不拆开这一行。 */
export interface PalletPiece {
  readonly lpnId: string;
  readonly lpnCode: string;
  readonly lineId: string;
  readonly skuId: string;
  readonly locationId: string;
  readonly batchNo: string;
  readonly quantity: number;
}

export interface SuggestedPallet {
  readonly lpnId: string;
  readonly lpnCode: string;
  readonly quantity: number;
}

/** 组合搜索的上限。再多就只在件数最大的这些托里挑。 */
const SUBSET_LIMIT = 16;

/** 这个库位桶上还装着该 SKU 批次的托盘，按托盘号排序。 */
export function listPalletPieces(
  ws: WmsWorkspace,
  skuId: string,
  locationId: string,
  batchNo: string,
): PalletPiece[] {
  if (!lpnEnabled(ws)) return [];
  const pieces: PalletPiece[] = [];
  for (const lpn of ws.lpns.list()) {
    if (lpn.locationId !== locationId) continue;
    const line = ws.lpns.lineOf(lpn.id, skuId, batchNo);
    if (!line || line.quantity <= QTY_EPS) continue;
    pieces.push({
      lpnId: lpn.id,
      lpnCode: lpn.lpnCode,
      lineId: line.id,
      skuId,
      locationId,
      batchNo,
      quantity: line.quantity,
    });
  }
  pieces.sort((a, b) => a.lpnCode.localeCompare(b.lpnCode, undefined, { numeric: true }));
  return pieces;
}

/**
 * 用整托凑数量，不拆托。
 * 优先刚好凑满；凑不满就尽量多装。同样多的货，托数少的优先。
 */
export function selectWholePallets(pieces: readonly PalletPiece[], quantity: number): PalletPiece[] {
  const need = quantizeQty(quantity);
  if (need <= QTY_EPS) return [];
  let pool = pieces.filter((piece) => piece.quantity <= need + QTY_EPS);
  if (pool.length > SUBSET_LIMIT) {
    pool = [...pool]
      .sort((a, b) => b.quantity - a.quantity || a.lpnCode.localeCompare(b.lpnCode, undefined, { numeric: true }))
      .slice(0, SUBSET_LIMIT);
  }
  pool.sort((a, b) => a.lpnCode.localeCompare(b.lpnCode, undefined, { numeric: true }));
  let best: PalletPiece[] = [];
  let bestSum = 0;
  const limit = 1 << pool.length;
  for (let mask = 1; mask < limit; mask += 1) {
    let sum = 0;
    let count = 0;
    let overflow = false;
    for (let i = 0; i < pool.length; i += 1) {
      if ((mask & (1 << i)) === 0) continue;
      sum = quantizeQty(sum + pool[i]!.quantity);
      count += 1;
      if (sum > need + QTY_EPS) {
        overflow = true;
        break;
      }
    }
    if (overflow) continue;
    const better = sum > bestSum + QTY_EPS || (Math.abs(sum - bestSum) <= QTY_EPS && count < best.length);
    if (!better) continue;
    const chosen: PalletPiece[] = [];
    for (let i = 0; i < pool.length; i += 1) {
      if ((mask & (1 << i)) !== 0) chosen.push(pool[i]!);
    }
    best = chosen;
    bestSum = sum;
  }
  return best;
}

/** 未关拣货单上已经确认的托。正在重拣的那一行不算占用。 */
export function claimedPalletIds(ws: WmsWorkspace, exceptLineId?: string): Map<string, string> {
  const claimed = new Map<string, string>();
  if (!lpnEnabled(ws)) return claimed;
  for (const picking of ws.pickings.list('created')) {
    for (const line of ws.pickings.lines(picking.id)) {
      if (line.id === exceptLineId) continue;
      for (const take of line.pickedLpns) claimed.set(take.lpnId, picking.pickingNo);
    }
  }
  return claimed;
}

/**
 * 给一行出库数量选建议托，并把选中的托放进 blocked，同一张拣货单后面的行不再用。
 * 托盘模块关着时返回空。
 */
export function suggestPallets(
  ws: WmsWorkspace,
  skuId: string,
  locationId: string,
  batchNo: string,
  quantity: number,
  blocked: Set<string>,
): SuggestedPallet[] {
  const pieces = listPalletPieces(ws, skuId, locationId, batchNo).filter((piece) => !blocked.has(piece.lpnId));
  const chosen = selectWholePallets(pieces, quantity);
  for (const piece of chosen) blocked.add(piece.lpnId);
  return chosen.map((piece) => ({ lpnId: piece.lpnId, lpnCode: piece.lpnCode, quantity: piece.quantity }));
}

/**
 * 出库预检：能用整托凑上的数量不算散货。
 * 返回的托还没出库，调用方只在真正扣库存时清掉。
 */
export function coverLinesWithPallets<
  T extends { skuId: string; locationId: string; batchNo: string; quantity: number },
>(ws: WmsWorkspace, lines: readonly T[]): { lines: (T & { lpnCovered: number })[]; takes: PalletPiece[] } {
  if (!lpnEnabled(ws)) {
    return { lines: lines.map((line) => ({ ...line, lpnCovered: 0 })), takes: [] };
  }
  const blocked = new Set(claimedPalletIds(ws).keys());
  const takes: PalletPiece[] = [];
  const covered = lines.map((line) => {
    const pieces = listPalletPieces(ws, line.skuId, line.locationId, line.batchNo).filter(
      (piece) => !blocked.has(piece.lpnId),
    );
    const chosen = selectWholePallets(pieces, line.quantity);
    for (const piece of chosen) blocked.add(piece.lpnId);
    takes.push(...chosen);
    return {
      ...line,
      lpnCovered: quantizeQty(chosen.reduce((sum, piece) => sum + piece.quantity, 0)),
    };
  });
  return { lines: covered, takes };
}

export function resolveNamedPallets(
  ws: WmsWorkspace,
  skuId: string,
  skuCode: string,
  requests: readonly { lpnCode: string; batchNo?: string }[],
  fallbackBatchNo: string,
  exceptLineId?: string,
): PalletPiece[] {
  if (!lpnEnabled(ws)) throw new LpnDisabledError();
  const claimed = claimedPalletIds(ws, exceptLineId);
  const takes: PalletPiece[] = [];
  const seen = new Set<string>();
  for (const request of requests) {
    const lpnCode = request.lpnCode.trim();
    if (!lpnCode) throw new LpnPickError('托盘号不能为空');
    if (seen.has(lpnCode)) throw new LpnPickError(`托盘 ${lpnCode} 写了两次`);
    seen.add(lpnCode);
    const lpn = ws.lpns.byCode(lpnCode);
    if (!lpn) throw new LpnNotFoundError(lpnCode);
    const owner = claimed.get(lpn.id);
    if (owner) throw new LpnPickError(`托盘 ${lpnCode} 已经在拣货单 ${owner} 上`);
    const batchNo = request.batchNo ? resolveBatch(request.batchNo, undefined).batchNo : fallbackBatchNo;
    const row = ws.lpns.lineOf(lpn.id, skuId, batchNo);
    if (!row || row.quantity <= QTY_EPS) {
      throw new LpnPickError(`托盘 ${lpnCode} 上没有 ${skuCode} / ${batchNo}`);
    }
    takes.push({
      lpnId: lpn.id,
      lpnCode: lpn.lpnCode,
      lineId: row.id,
      skuId,
      locationId: lpn.locationId,
      batchNo,
      quantity: row.quantity,
    });
  }
  return takes;
}

/** 点名的托必须整托落在这次的实拣桶里。 */
export function assertPalletsFitBuckets(
  takes: readonly PalletPiece[],
  buckets: readonly { locationId: string; batchNo: string; quantity: number }[],
): void {
  const groups = new Map<string, { quantity: number; codes: string[] }>();
  for (const take of takes) {
    const key = `${take.locationId}\0${take.batchNo}`;
    const group = groups.get(key) ?? { quantity: 0, codes: [] };
    group.quantity = quantizeQty(group.quantity + take.quantity);
    group.codes.push(take.lpnCode);
    groups.set(key, group);
  }
  for (const [key, group] of groups) {
    const [locationId, batchNo] = key.split('\0');
    const bucket = buckets.find((row) => row.locationId === locationId && row.batchNo === batchNo);
    const label = group.codes.join('、');
    if (!bucket) throw new LpnPickError(`托盘 ${label} 不在这次的实拣库位上`);
    if (bucket.quantity + QTY_EPS < group.quantity) {
      throw new LpnPickError(
        `托盘 ${label} 上一共 ${group.quantity}，这次这个库位只拣 ${bucket.quantity}。按托拣货要整托带走`,
      );
    }
  }
}

/** 没点名托盘时，按每个实拣桶自动凑整托。 */
export function autoBindPallets(
  ws: WmsWorkspace,
  skuId: string,
  buckets: readonly { locationId: string; batchNo: string; quantity: number }[],
  exceptLineId?: string,
): PalletPiece[] {
  if (!lpnEnabled(ws) || buckets.length === 0) return [];
  const blocked = new Set(claimedPalletIds(ws, exceptLineId).keys());
  const takes: PalletPiece[] = [];
  for (const bucket of buckets) {
    const pieces = listPalletPieces(ws, skuId, bucket.locationId, bucket.batchNo).filter(
      (piece) => !blocked.has(piece.lpnId),
    );
    const chosen = selectWholePallets(pieces, bucket.quantity);
    for (const piece of chosen) blocked.add(piece.lpnId);
    takes.push(...chosen);
  }
  return takes;
}

export function coveredQty(takes: readonly PalletPiece[], locationId: string, batchNo: string): number {
  return quantizeQty(
    takes
      .filter((take) => take.locationId === locationId && take.batchNo === batchNo)
      .reduce((sum, take) => sum + take.quantity, 0),
  );
}

/** 托上的序列号必须整托出现在出库单上，否则不能按托拣。 */
export function assertPalletSerials(
  ws: WmsWorkspace,
  sku: { id: string; skuCode: string; serialTracked: boolean },
  takes: readonly PalletPiece[],
  orderSerials: readonly string[] | undefined,
): void {
  if (!serialEnabled(ws) || !sku.serialTracked || takes.length === 0) return;
  const wanted = new Set(orderSerials ?? []);
  for (const take of takes) {
    const ons = ws.serials
      .list({ lpnId: take.lpnId, status: 'in' })
      .filter((row) => row.skuId === sku.id && row.batchNo === take.batchNo);
    if (Math.abs(ons.length - take.quantity) > QTY_EPS) {
      throw new LpnPickError(`托盘 ${take.lpnCode} 的件数和序列号个数不一致`);
    }
    for (const serial of ons) {
      if (!wanted.has(serial.serialNo)) {
        throw new LpnPickError(
          `托盘 ${take.lpnCode} 上的序列号 ${serial.serialNo} 不在这张出库单上。按托拣货要整托带走`,
        );
      }
    }
  }
}

/**
 * 关单前再看一眼托还在不在、件数有没有变。
 * 返回的 lineId 是现在的托盘行，用来把件数写成 0。
 */
export function reloadPalletTakes(
  ws: WmsWorkspace,
  recorded: readonly { lpnId: string; lpnCode: string; batchNo: string; quantity: number }[],
  skuId: string,
  buckets: readonly { locationId: string; batchNo: string }[],
): PalletPiece[] {
  return recorded.map((take) => {
    const lpn = ws.lpns.byId(take.lpnId);
    if (!lpn) throw new LpnPickError(`托盘 ${take.lpnCode} 不在了，请重新确认这行`);
    const live = ws.lpns.lineOf(take.lpnId, skuId, take.batchNo);
    if (!live || Math.abs(live.quantity - take.quantity) > QTY_EPS) {
      throw new LpnPickError(`托盘 ${take.lpnCode} 上的件数变了，请重新确认这行`);
    }
    if (!buckets.some((bucket) => bucket.locationId === lpn.locationId && bucket.batchNo === take.batchNo)) {
      throw new LpnPickError(`托盘 ${take.lpnCode} 已经不在实拣库位上，请重新确认这行`);
    }
    return {
      lpnId: lpn.id,
      lpnCode: lpn.lpnCode,
      lineId: live.id,
      skuId,
      locationId: lpn.locationId,
      batchNo: take.batchNo,
      quantity: live.quantity,
    };
  });
}

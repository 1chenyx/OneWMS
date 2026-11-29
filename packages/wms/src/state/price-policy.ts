import type { WmsWorkspace } from '../wms.js';
import { PriceDisabledError, PriceInvalidError } from '../errors.js';

/** 单价上限。和安全库存同一个数量级，挡住把数量误填进价格。 */
export const PRICE_MAX = 1_000_000_000;

/** 价格模块开着。缺模块或 enabled 不是 true 都算关。 */
export function priceEnabled(ws: WmsWorkspace): boolean {
  return ws.profile.getSnapshot().modules['module.price']?.enabled === true;
}

/**
 * 价格归一：null = 明确不标价；数字保留 4 位小数。
 * 调用方用「键在不在」区分不改和清空，这里只校验已经出现的值。
 */
export function normalizePrice(value: unknown, label: string): number | null {
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > PRICE_MAX) {
    throw new PriceInvalidError(label);
  }
  return Math.round(value * 10000) / 10000;
}

/** 行金额，四舍五入到分。数量可以是 3 位小数。 */
export function moneyAmount(quantity: number, unitPrice: number): number {
  return Math.round(quantity * unitPrice * 100) / 100;
}

/** 有标价的行才合计。一行都没价时不返回金额，避免把「没标价」说成 0。 */
export function sumMoney(lines: readonly { quantity: number; unitPrice?: number }[]): number | undefined {
  let cents = 0;
  let any = false;
  for (const line of lines) {
    if (typeof line.unitPrice !== 'number') continue;
    any = true;
    cents += Math.round(line.quantity * line.unitPrice * 100);
  }
  return any ? cents / 100 : undefined;
}

/** 模块关闭时，商品上只要带了成本价或售价就拒绝。 */
export function rejectSkuPricesWhenOff(ws: WmsWorkspace, params: object): void {
  if (priceEnabled(ws)) return;
  if (Object.hasOwn(params, 'costPrice') || Object.hasOwn(params, 'salePrice')) throw new PriceDisabledError();
}

/**
 * 把单据行上的单价落成数字。
 * 关着模块时带了 unitPrice 就拒绝，并且不从商品档案带价。
 * 开着时：行上写了用行上的（null = 这行不标价）；没写则退货沿用原单，
 * 否则入库用成本价、出库用售价。档案也没价就保持不标价。
 */
export function applyLinePrices<T extends { skuCode?: string; batchNo?: string }>(
  ws: WmsWorkspace,
  direction: 'in' | 'out',
  lines: readonly (T & { unitPrice?: unknown })[],
  sourceLines?: readonly { skuId: string; batchNo: string; unitPrice?: number }[],
): T[] {
  if (!priceEnabled(ws)) {
    for (const line of lines) {
      if (line && typeof line === 'object' && Object.hasOwn(line, 'unitPrice')) throw new PriceDisabledError();
    }
    return lines.map((line) => {
      if (!line || typeof line !== 'object') return line;
      const { unitPrice: _drop, ...rest } = line;
      return rest as T;
    });
  }
  return lines.map((line) => {
    const hasExplicit = Boolean(line && typeof line === 'object' && Object.hasOwn(line, 'unitPrice'));
    const sku = typeof line?.skuCode === 'string' && line.skuCode ? ws.skus.byCode(line.skuCode) : undefined;
    const source =
      !hasExplicit && sourceLines && sku
        ? sourceLines.find((row) => {
            if (row.skuId !== sku.id || row.unitPrice == null) return false;
            if (line.batchNo) return row.batchNo === line.batchNo;
            return true;
          })
        : undefined;
    const unitPrice = resolveUnitPrice({
      hasExplicit,
      explicit: line?.unitPrice,
      direction,
      skuCost: sku?.costPrice,
      skuSale: sku?.salePrice,
      sourceUnitPrice: source?.unitPrice,
    });
    const { unitPrice: _drop, ...rest } = line ?? ({} as T & { unitPrice?: unknown });
    return (unitPrice === undefined ? rest : { ...rest, unitPrice }) as T;
  });
}

function resolveUnitPrice(args: {
  hasExplicit: boolean;
  explicit: unknown;
  direction: 'in' | 'out';
  skuCost?: number;
  skuSale?: number;
  sourceUnitPrice?: number;
}): number | undefined {
  if (args.hasExplicit) {
    const price = normalizePrice(args.explicit, '单价');
    return price === null ? undefined : price;
  }
  if (args.sourceUnitPrice != null) return args.sourceUnitPrice;
  return args.direction === 'in' ? args.skuCost : args.skuSale;
}

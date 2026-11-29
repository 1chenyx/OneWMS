/**
 * 数量展示（A3）：带单位的数量统一拼装——`3.5 kg`；空单位原样返回（兼容存量档与汇总值）。
 * 全项目数量渲染共用（库存/单据/拣货/盘点/效期/打印），避免各页自拼格式漂移。
 */
export function fmtQty(qty: number, unit?: string | null): string {
  return unit ? `${qty} ${unit}` : String(qty);
}

/**
 * 单据行数量（包装录入）：有录入快照时显示「原录入 + 基本」——`2 箱（48 瓶）`；
 * 按基本单位录入的行（无快照）退回 fmtQty。库存与账面始终是基本单位，这里只是把开单时怎么录的还原出来。
 */
export function fmtQtyEntered(line: {
  quantity: number;
  unit?: string | null;
  enteredQty?: number | null;
  enteredUnit?: string | null;
}): string {
  if (line.enteredQty == null || !line.enteredUnit) return fmtQty(line.quantity, line.unit);
  return `${line.enteredQty} ${line.enteredUnit}${line.unit ? `（${line.quantity} ${line.unit}）` : ''}`;
}

/**
 * SKU 单位列：`瓶（箱=24、包=6）`；没有包装时就是基本单位本身，空单位返回 '-'。
 * ratio 按 3 位小数量化后去尾零（24 → `24`，1.5 → `1.5`）。
 */
export function fmtUnitWithPackages(
  unit: string | null | undefined,
  packages?: readonly { unit: string; ratio: number }[] | null,
): string {
  if (!unit) return '-';
  if (!packages || packages.length === 0) return unit;
  return `${unit}（${packages.map((p) => `${p.unit}=${trimNum(p.ratio)}`).join('、')}）`;
}

function trimNum(n: number): string {
  return String(Number(n.toFixed(3)));
}

/** 单价，至少两位、最多四位小数。 */
export function fmtPrice(price: number): string {
  return price.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

/** 金额，到分。 */
export function fmtMoney(amount: number): string {
  return amount.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** 行金额。单价按基本单位，quantity 也要是基本单位数量。没标价返回 null。 */
export function lineAmount(quantity: number, unitPrice: number | null | undefined): number | null {
  if (unitPrice == null) return null;
  return Math.round(quantity * unitPrice * 100) / 100;
}

/** 开单时的默认单价：入库用成本价，出库用售价。档案没这个价就返回 null。 */
export function catalogUnitPrice(
  sku: { costPrice?: number | null; salePrice?: number | null } | undefined,
  direction: 'in' | 'out',
): number | null {
  if (!sku) return null;
  const price = direction === 'in' ? sku.costPrice : sku.salePrice;
  return typeof price === 'number' ? price : null;
}

/** 单据金额。有标价的行才加总；一行都没价返回 null，不当成 0。 */
export function orderAmount(lines: readonly { quantity: number; unitPrice?: number | null }[]): number | null {
  let cents = 0;
  let any = false;
  for (const line of lines) {
    if (line.unitPrice == null) continue;
    any = true;
    cents += Math.round(line.quantity * line.unitPrice * 100);
  }
  return any ? cents / 100 : null;
}

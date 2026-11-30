import { QTY_EPS, quantizeQty } from './inventory-policy.js';

/** 一层包装。qtyPerLevel 是这一层折多少基本单位。 */
export interface PackBreakLevel {
  name: string;
  qtyPerLevel: number;
}

/**
 * 把基本单位数量拆成整层加散件。从含量大的一层开始取整。
 * 26 瓶、箱=24、中包=6 → 「1 箱 + 2 瓶」。没有一层能用时 used 为 false。
 */
export function breakPackQty(
  quantity: number,
  baseUnit: string | null,
  levels: readonly PackBreakLevel[],
): { text: string; loose: number; used: boolean } {
  const ordered = [...levels]
    .filter((level) => level.qtyPerLevel > 0)
    .sort((a, b) => b.qtyPerLevel - a.qtyPerLevel || a.name.localeCompare(b.name, 'zh'));
  let left = quantizeQty(quantity);
  const parts: string[] = [];
  let used = false;
  for (const level of ordered) {
    const count = Math.floor((left + QTY_EPS) / level.qtyPerLevel);
    if (count <= 0) continue;
    used = true;
    parts.push(`${count} ${level.name}`);
    left = quantizeQty(left - count * level.qtyPerLevel);
  }
  if (left > QTY_EPS) parts.push(baseUnit ? `${trimNum(left)} ${baseUnit}` : trimNum(left));
  return { text: parts.join(' + '), loose: left > QTY_EPS ? left : 0, used };
}

function trimNum(n: number): string {
  return String(Number(n.toFixed(3)));
}

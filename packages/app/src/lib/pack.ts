/**
 * 把基本单位数量拆成整层加散件。从含量大的一层开始取整。
 * 26 瓶、箱=24、中包=6 → 「1 箱 + 2 瓶」。没有一层能用时返回 null，页面不显示这句话。
 * 只给提示，不改应拣数量。
 */

const QTY_EPS = 1e-9;

export interface PackBreakLevel {
  name: string;
  qtyPerLevel: number;
}

export function breakPacks(
  quantity: number,
  baseUnit: string | null | undefined,
  levels: readonly PackBreakLevel[] | null | undefined,
): string | null {
  const ordered = [...(levels ?? [])]
    .filter((level) => level.qtyPerLevel > 0)
    .sort((a, b) => b.qtyPerLevel - a.qtyPerLevel || a.name.localeCompare(b.name, 'zh'));
  let left = quantize(quantity);
  const parts: string[] = [];
  let used = false;
  for (const level of ordered) {
    const count = Math.floor((left + QTY_EPS) / level.qtyPerLevel);
    if (count <= 0) continue;
    used = true;
    parts.push(`${count} ${level.name}`);
    left = quantize(left - count * level.qtyPerLevel);
  }
  if (!used) return null;
  if (left > QTY_EPS) parts.push(baseUnit ? `${trimNum(left)} ${baseUnit}` : trimNum(left));
  return parts.join(' + ');
}

function quantize(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function trimNum(n: number): string {
  return String(Number(n.toFixed(3)));
}

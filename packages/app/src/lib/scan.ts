import type { Sku } from '../api/client';
import { fmtQty } from './format';

/**
 * 扫码 / 数量快捷写法的共用底座（开单、库存查询、盘点三页一致）。
 * 三页的扫码语义必须永远一致：改这里，三处一起生效。
 */

/** 一个扫码目标：SKU + 命中的录入单位（'' = 基本单位语义） */
export interface ScanTarget {
  sku: Sku;
  unit: string;
}

/**
 * 扫码目标解析：基本条码 / SKU 编码 → 该货（基本单位语义）；
 * 包装级条码（箱码）→ 该货 + 对应包装单位。箱码只在「包装单位还在该货的
 * 包装清单里」时识读（与 wms.sku.resolve 同口径——商品删掉默认包装后，
 * 悬挂的旧码不再识读，避免按已废弃的换算比例入账）。
 * 包装层级条码排在箱码之后。服务端只在模块开着、且含量仍和包装换算一致时才带上 packLevels。
 */
export function findScanTarget(rows: readonly Sku[], code: string): ScanTarget | null {
  const byBase = rows.find((item) => item.barcode === code);
  if (byBase) return { sku: byBase, unit: '' };
  const byCode = rows.find((item) => item.skuCode === code);
  if (byCode) return { sku: byCode, unit: '' };
  for (const sku of rows) {
    for (const [unit, bc] of Object.entries(sku.packageBarcodes ?? {})) {
      if (bc === code && sku.packages?.some((p) => p.unit === unit)) return { sku, unit };
    }
  }
  for (const sku of rows) {
    for (const level of sku.packLevels ?? []) {
      if (level.barcode && level.barcode === code) return { sku, unit: level.name };
    }
  }
  return null;
}

/**
 * 箱码命中时的一次性提示；基本条码 / 编码返回 null（不打扰）。
 * 页面只做定位时，靠这句话告诉操作员「这枪认出的是箱」。
 */
export function packageHint(t: ScanTarget): string | null {
  if (!t.unit) return null;
  const pkg = t.sku.packages?.find((p) => p.unit === t.unit);
  return pkg ? `识别到${t.unit}码：${t.sku.skuCode} · 1${t.unit} = ${pkg.ratio} ${t.sku.unit ?? ''}`.trim() : null;
}

/**
 * 基本单位数量的双单位回显：「120 瓶（5 箱）」——挑能整除的最大包装；
 * 除不尽（117 瓶）或没有包装时只给基本单位。提交回显用，让「5箱」的录入结果可核对。
 */
export function describeQty(
  qty: number,
  unit?: string | null,
  packages?: readonly { unit: string; ratio: number }[] | null,
): string {
  const base = fmtQty(qty, unit);
  if (!unit || !packages) return base;
  const pkg = [...packages]
    .sort((a, b) => b.ratio - a.ratio)
    .find((p) => p.ratio > 0 && Number.isInteger(Math.round((qty / p.ratio) * 1e9) / 1e9));
  return pkg ? `${base}（${Number((qty / pkg.ratio).toFixed(3))} ${pkg.unit}）` : base;
}

/** 数量框文本 → { 数量, 录入单位 }：认「2」「2.5」「2箱」（单位须是该 SKU 定义的） */
export function parseQtyText(raw: string, sku: Sku | undefined): { quantity: number; unit?: string } | null {
  const m = raw.match(/^\s*(\d+(?:\.\d+)?)\s*(.*?)\s*$/);
  if (!m) return null;
  const quantity = Number(m[1]);
  if (!Number.isFinite(quantity)) return null;
  const suffix = m[2] ?? '';
  if (!suffix) return { quantity };
  if (!sku) return null;
  if (suffix === sku.unit) return { quantity, unit: '' };
  if (sku.packages?.some((p) => p.unit === suffix)) return { quantity, unit: suffix };
  return null; // 单位认不出：只当文本，不改数量
}

/**
 * 变化量文本（库存调整 delta，正入负出）→ 折成基本单位的带符号数。
 * 认「20」「-5」「0.5」「-1箱」「2箱」：包装写法当场按换算比例折算
 * （服务端的 delta 恒按基本单位计，前端不传单位）。认不出返回 null。
 */
export function parseDeltaText(raw: string, sku: Sku | undefined): number | null {
  const m = raw.match(/^\s*([+-]?)\s*(\d+(?:\.\d+)?)\s*(.*?)\s*$/);
  if (!m) return null;
  const sign = m[1] === '-' ? -1 : 1;
  const num = Number(m[2]);
  if (!Number.isFinite(num)) return null;
  const suffix = m[3] ?? '';
  const delta = sign * num;
  if (!suffix) return delta;
  if (!sku) return null;
  if (suffix === sku.unit) return delta;
  const pkg = sku.packages?.find((p) => p.unit === suffix);
  if (!pkg) return null;
  return Number((delta * pkg.ratio).toFixed(3));
}

import { randomUUID } from 'node:crypto';
import type { ToolDefinition } from '@one/core';
import type { WmsWorkspace } from '../wms.js';
import { WMS_EVENT_TYPES, type PackagingCartonPayload, type SkuPackLevelPayload } from '../events/catalog.js';
import {
  PackagingCartonError,
  PackagingDisabledError,
  PackagingLevelError,
  SkuNotFoundError,
} from '../errors.js';
import { QTY_EPS, assertPositiveQty, quantizeQty } from '../state/inventory-policy.js';
import { breakPackQty } from '../state/pack-break.js';
import type { SkuRecord } from '../views/sku-view.js';
import type { PackLevelRecord } from '../views/pack-view.js';
import { def, type WorkspaceResolver } from './tool-def.js';

/**
 * 多级包装。含量沿用商品上已有的包装换算，这里补尺寸、条码和纸箱。
 * 库存仍按基本单位记。模块关闭时四个工具都拒绝，已登记的行留下。
 */

const MM_MAX = 10_000;
const WEIGHT_MAX = 1_000_000;

function packagingOn(ws: WmsWorkspace): boolean {
  return ws.profile.getSnapshot().modules['module.packaging']?.enabled === true;
}

function suggestOn(ws: WmsWorkspace): boolean {
  return ws.profile.getSnapshot().modules['module.packaging']?.settings?.suggestCarton === true;
}

function packOn(ws: WmsWorkspace): boolean {
  return ws.profile.getSnapshot().modules['module.pack']?.enabled === true;
}

export function levelIsLive(sku: SkuRecord, level: PackLevelRecord): boolean {
  const pkg = sku.packages?.find((item) => item.unit === level.name);
  return pkg != null && Math.abs(pkg.ratio - level.qtyPerLevel) <= QTY_EPS;
}

function liveLevels(ws: WmsWorkspace, sku: SkuRecord): PackLevelRecord[] {
  return ws.packs.ofSku(sku.id).filter((level) => levelIsLive(sku, level));
}

function requireOn(ws: WmsWorkspace): void {
  if (!packagingOn(ws)) throw new PackagingDisabledError();
}

function readName(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new PackagingLevelError('这一层没有名称');
  return value.trim();
}

function optionalText(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') throw new PackagingLevelError('条码要是文本');
  const text = value.trim();
  return text || null;
}

function readSides(
  raw: Record<string, unknown>,
  error: (message: string) => Error,
): { lengthMm: number; widthMm: number; heightMm: number } | null {
  const lengthMm = raw.l ?? raw.lengthMm;
  const widthMm = raw.w ?? raw.widthMm;
  const heightMm = raw.h ?? raw.heightMm;
  const present = [lengthMm, widthMm, heightMm].filter((item) => item != null && item !== '');
  if (present.length === 0) return null;
  if (present.length !== 3) throw error('长宽高要一起填，单位是毫米');
  const sides = [lengthMm, widthMm, heightMm].map((item, index) => {
    const label = ['长', '宽', '高'][index]!;
    if (typeof item !== 'number' || !Number.isInteger(item) || item < 1 || item > MM_MAX) {
      throw error(`${label}要是 1 到 ${MM_MAX} 的整数，单位是毫米`);
    }
    return item;
  });
  return { lengthMm: sides[0]!, widthMm: sides[1]!, heightMm: sides[2]! };
}

function barcodeOwner(ws: WmsWorkspace, barcode: string, skuId: string): string | undefined {
  for (const sku of ws.skus.list()) {
    if (sku.barcode === barcode) return sku.skuCode;
    for (const code of Object.values(sku.packageBarcodes ?? {})) {
      if (code === barcode && sku.id !== skuId) return sku.skuCode;
    }
  }
  const level = ws.packs.byBarcode(barcode);
  if (level && level.skuId !== skuId) {
    return ws.skus.byId(level.skuId)?.skuCode ?? level.skuId;
  }
  return undefined;
}

interface LevelInput {
  name?: unknown;
  qtyPerLevel?: unknown;
  barcode?: unknown;
  l?: unknown;
  w?: unknown;
  h?: unknown;
  lengthMm?: unknown;
  widthMm?: unknown;
  heightMm?: unknown;
  weight?: unknown;
  weightG?: unknown;
}

function readLevels(ws: WmsWorkspace, sku: SkuRecord, raw: unknown): SkuPackLevelPayload[] {
  if (!Array.isArray(raw)) throw new PackagingLevelError('包装层级要是数组');
  const seen = new Set<string>();
  const barcodes = new Set<string>();
  const levels: SkuPackLevelPayload[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new PackagingLevelError('每一层要是对象');
    const row = item as LevelInput;
    const name = readName(row.name);
    if (seen.has(name)) throw new PackagingLevelError(`层级 ${name} 重复`);
    seen.add(name);
    const pkg = sku.packages?.find((unit) => unit.unit === name);
    if (!pkg) throw new PackagingLevelError(`商品没有包装单位 ${name}`);
    const qtyPerLevel = assertPositiveQty(row.qtyPerLevel, `${name} 的含量`);
    if (Math.abs(qtyPerLevel - pkg.ratio) > QTY_EPS) {
      throw new PackagingLevelError(`${name} 的含量要和包装换算一致`);
    }
    const barcode = optionalText(row.barcode);
    if (barcode) {
      if (barcodes.has(barcode)) throw new PackagingLevelError(`条码 ${barcode} 重复`);
      barcodes.add(barcode);
      const owner = barcodeOwner(ws, barcode, sku.id);
      if (owner && owner !== sku.skuCode) throw new PackagingLevelError(`条码 ${barcode} 和 ${owner} 的条码相同`);
      if (sku.barcode === barcode) throw new PackagingLevelError(`条码 ${barcode} 和 ${sku.skuCode} 的条码相同`);
      const gtin = ws.gtins.byGtin(barcode);
      if (gtin) {
        const gtinOwner = ws.skus.byId(gtin.skuId)?.skuCode ?? gtin.skuId;
        throw new PackagingLevelError(`条码 ${barcode} 和 ${gtinOwner} 的条码相同`);
      }
    }
    const sides = readSides(row as unknown as Record<string, unknown>, (message) => new PackagingLevelError(message));
    const weightRaw = row.weight ?? row.weightG;
    let weightG: number | null = null;
    if (weightRaw != null && weightRaw !== '') {
      if (typeof weightRaw !== 'number' || !Number.isInteger(weightRaw) || weightRaw < 1 || weightRaw > WEIGHT_MAX) {
        throw new PackagingLevelError(`毛重要是 1 到 ${WEIGHT_MAX} 的整数，单位是克`);
      }
      weightG = weightRaw;
    }
    levels.push({
      levelId: randomUUID(),
      name,
      qtyPerLevel,
      barcode,
      lengthMm: sides?.lengthMm ?? null,
      widthMm: sides?.widthMm ?? null,
      heightMm: sides?.heightMm ?? null,
      weightG,
    });
  }
  return levels.sort((a, b) => a.qtyPerLevel - b.qtyPerLevel || a.name.localeCompare(b.name, 'zh'));
}

interface CartonInput {
  code?: unknown;
  cartonCode?: unknown;
  name?: unknown;
  l?: unknown;
  w?: unknown;
  h?: unknown;
  lengthMm?: unknown;
  widthMm?: unknown;
  heightMm?: unknown;
}

function readCartons(raw: unknown): PackagingCartonPayload[] {
  if (!Array.isArray(raw)) throw new PackagingCartonError('纸箱要是数组');
  const seen = new Set<string>();
  const cartons: PackagingCartonPayload[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new PackagingCartonError('每一只纸箱要是对象');
    const row = item as CartonInput;
    const codeRaw = row.cartonCode ?? row.code;
    if (typeof codeRaw !== 'string' || !codeRaw.trim()) throw new PackagingCartonError('纸箱编码不能空');
    const cartonCode = codeRaw.trim();
    if (seen.has(cartonCode)) throw new PackagingCartonError(`纸箱 ${cartonCode} 重复`);
    seen.add(cartonCode);
    if (typeof row.name !== 'string' || !row.name.trim()) throw new PackagingCartonError('纸箱名称不能空');
    const sides = readSides(row as unknown as Record<string, unknown>, (message) => new PackagingCartonError(message));
    if (!sides) throw new PackagingCartonError('纸箱要填长宽高，单位是毫米');
    cartons.push({
      cartonId: randomUUID(),
      cartonCode,
      name: row.name.trim(),
      lengthMm: sides.lengthMm,
      widthMm: sides.widthMm,
      heightMm: sides.heightMm,
    });
  }
  return cartons.sort((a, b) => a.cartonCode.localeCompare(b.cartonCode, 'zh'));
}

function publicLevel(level: SkuPackLevelPayload | PackLevelRecord) {
  return {
    name: level.name,
    qtyPerLevel: level.qtyPerLevel,
    barcode: level.barcode ?? null,
    lengthMm: level.lengthMm ?? null,
    widthMm: level.widthMm ?? null,
    heightMm: level.heightMm ?? null,
    weightG: level.weightG ?? null,
  };
}

export function createPackagingTools(resolveWorkspace: WorkspaceResolver): ToolDefinition[] {
  const setLevels: ToolDefinition<{ skuCode: string; levels: unknown[] }> = {
    id: 'wms.packaging.set',
    label: '设置包装',
    description:
      '整体替换一个商品的包装层级。每一层的名称和含量必须和商品上已有的包装换算一致，含量是折多少基本单位。可以带条码、长宽高（毫米）和毛重（克）。传空数组等于清空。不改库存口径。模块关闭时拒绝。',
    parameters: {
      type: 'object',
      properties: {
        skuCode: { type: 'string', description: '商品编码' },
        levels: {
          type: 'array',
          description: '层级数组。元素 { name, qtyPerLevel, barcode?, l?, w?, h?, weight? }。长宽高是毫米，毛重是克',
          items: { type: 'object' },
        },
      },
      required: ['skuCode', 'levels'],
    },
    permission: 'write',
    handler: (params, ctx) => {
      const ws = resolveWorkspace(ctx.workspaceId);
      ws.sync();
      requireOn(ws);
      const skuCode = params.skuCode.trim();
      const sku = ws.skus.byCode(skuCode);
      if (!sku) throw new SkuNotFoundError(skuCode);
      const levels = readLevels(ws, sku, params.levels);
      ctx.appendEvent(WMS_EVENT_TYPES.skuPackLevelsSet, { skuId: sku.id, skuCode: sku.skuCode, levels });
      ws.sync();
      return { skuCode: sku.skuCode, levels: levels.map(publicLevel) };
    },
  };

  const convert: ToolDefinition<{ skuCode: string; level: string; count: number }> = {
    id: 'wms.packaging.convert',
    label: '包装换算',
    description:
      '按已登记的包装层级把包装数量折成基本单位，并给出整层加散件的展示。商品没登记该层级，或含量已经和包装换算不一致时拒绝。模块关闭时拒绝。',
    parameters: {
      type: 'object',
      properties: {
        skuCode: { type: 'string', description: '商品编码' },
        level: { type: 'string', description: '包装层级名，如 箱' },
        count: { type: 'number', description: '该层级的数量' },
      },
      required: ['skuCode', 'level', 'count'],
    },
    permission: 'read',
    handler: (params, ctx) => {
      const ws = resolveWorkspace(ctx.workspaceId);
      ws.sync();
      requireOn(ws);
      const skuCode = params.skuCode.trim();
      const sku = ws.skus.byCode(skuCode);
      if (!sku) throw new SkuNotFoundError(skuCode);
      const name = params.level.trim();
      const stored = ws.packs.ofSku(sku.id).find((level) => level.name === name);
      if (!stored) throw new PackagingLevelError(`商品没登记包装层级 ${name}`);
      if (!levelIsLive(sku, stored)) throw new PackagingLevelError(`${name} 的含量要和包装换算一致`);
      const count = assertPositiveQty(params.count, '包装数量');
      const quantity = quantizeQty(count * stored.qtyPerLevel);
      const broken = breakPackQty(quantity, sku.unit, liveLevels(ws, sku));
      return {
        skuCode: sku.skuCode,
        level: name,
        count,
        qtyPerLevel: stored.qtyPerLevel,
        quantity,
        unit: sku.unit,
        breakdown: broken.text,
      };
    },
  };

  const saveCartons: ToolDefinition<{ cartons: unknown[] }> = {
    id: 'wms.packaging.cartons',
    label: '设置纸箱',
    description:
      '整体替换本库的纸箱型号。每只箱子要有编码、名称和长宽高（毫米）。传空数组等于清空。只给打包推荐用，不拦操作。模块关闭时拒绝。',
    parameters: {
      type: 'object',
      properties: {
        cartons: {
          type: 'array',
          description: '纸箱数组。元素 { code, name, l, w, h }，长宽高是毫米',
          items: { type: 'object' },
        },
      },
      required: ['cartons'],
    },
    permission: 'write',
    handler: (params, ctx) => {
      const ws = resolveWorkspace(ctx.workspaceId);
      ws.sync();
      requireOn(ws);
      const cartons = readCartons(params.cartons);
      ctx.appendEvent(WMS_EVENT_TYPES.packagingCartonsSet, { cartons });
      ws.sync();
      return {
        cartons: cartons.map((carton) => ({
          cartonCode: carton.cartonCode,
          name: carton.name,
          lengthMm: carton.lengthMm,
          widthMm: carton.widthMm,
          heightMm: carton.heightMm,
        })),
      };
    },
  };

  const suggest: ToolDefinition<{ lines: { skuCode: string; quantity: number }[] }> = {
    id: 'wms.packaging.suggest',
    label: '推荐纸箱',
    description:
      '按商品包装尺寸和纸箱型号做长宽高加体积的简单匹配，选最小的一只装得下的箱子。装不下就说明没有更大的合适箱子。只给建议，不拦操作。suggestCarton 没打开、或打包没打开时不推荐。模块关闭时拒绝。',
    parameters: {
      type: 'object',
      properties: {
        lines: {
          type: 'array',
          description: '要装的货。元素 { skuCode, quantity }，quantity 是基本单位',
          items: { type: 'object' },
        },
      },
      required: ['lines'],
    },
    permission: 'read',
    handler: (params, ctx) => {
      const ws = resolveWorkspace(ctx.workspaceId);
      ws.sync();
      requireOn(ws);
      if (!suggestOn(ws)) return { suggested: null, reason: '纸箱推荐没打开' };
      if (!packOn(ws)) return { suggested: null, reason: '打包没打开，不推荐纸箱' };
      const cartons = ws.packs.cartons();
      if (cartons.length === 0) return { suggested: null, reason: '还没有纸箱型号' };
      if (!Array.isArray(params.lines) || params.lines.length === 0) {
        return { suggested: null, reason: '没有要装的货' };
      }
      const boxes: { sides: [number, number, number]; volume: number }[] = [];
      for (const line of params.lines) {
        if (!line || typeof line.skuCode !== 'string') throw new PackagingLevelError('每一行要有商品编码');
        const sku = ws.skus.byCode(line.skuCode.trim());
        if (!sku) throw new SkuNotFoundError(line.skuCode.trim());
        const quantity = assertPositiveQty(line.quantity, `${sku.skuCode} 的数量`);
        const sized = liveLevels(ws, sku)
          .filter((level) => level.lengthMm != null && level.widthMm != null && level.heightMm != null)
          .sort((a, b) => b.qtyPerLevel - a.qtyPerLevel);
        if (sized.length === 0) return { suggested: null, reason: `${sku.skuCode} 没有包装尺寸` };
        let left = quantity;
        for (const level of sized) {
          const count = Math.floor((left + QTY_EPS) / level.qtyPerLevel);
          if (count <= 0) continue;
          const sides = [level.lengthMm!, level.widthMm!, level.heightMm!].sort((a, b) => b - a) as [
            number,
            number,
            number,
          ];
          const volume = level.lengthMm! * level.widthMm! * level.heightMm!;
          for (let i = 0; i < count; i += 1) boxes.push({ sides, volume });
          left = quantizeQty(left - count * level.qtyPerLevel);
        }
        if (left > QTY_EPS) {
          return { suggested: null, reason: `${sku.skuCode} 有 ${left} ${sku.unit ?? '件'} 没有尺寸` };
        }
      }
      if (boxes.length === 0) return { suggested: null, reason: '没有要装的货' };
      const ordered = [...cartons].sort((a, b) => {
        const volume = a.lengthMm * a.widthMm * a.heightMm - b.lengthMm * b.widthMm * b.heightMm;
        return volume || a.cartonCode.localeCompare(b.cartonCode, 'zh');
      });
      const hit = ordered.find((carton) => cartonFits(carton, boxes));
      if (!hit) return { suggested: null, reason: '没有装得下的纸箱' };
      return {
        suggested: {
          cartonCode: hit.cartonCode,
          name: hit.name,
          lengthMm: hit.lengthMm,
          widthMm: hit.widthMm,
          heightMm: hit.heightMm,
        },
        reason: null,
      };
    },
  };

  return [def(setLevels), def(convert), def(saveCartons), def(suggest)];
}

function cartonFits(
  carton: { lengthMm: number; widthMm: number; heightMm: number },
  boxes: { sides: [number, number, number]; volume: number }[],
): boolean {
  const sides = [carton.lengthMm, carton.widthMm, carton.heightMm].sort((a, b) => b - a);
  const volume = carton.lengthMm * carton.widthMm * carton.heightMm;
  const need = boxes.reduce((sum, box) => sum + box.volume, 0);
  if (volume + QTY_EPS < need) return false;
  return boxes.every((box) => box.sides[0] <= sides[0]! && box.sides[1] <= sides[1]! && box.sides[2] <= sides[2]!);
}

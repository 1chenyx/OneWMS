import { randomUUID } from 'node:crypto';
import type { ToolDefinition } from '@one/core';
import type { WmsWorkspace } from '../wms.js';
import { WMS_EVENT_TYPES } from '../events/catalog.js';
import {
  Gs1BarcodeConflictError,
  Gs1CodeError,
  Gs1DisabledError,
  Gs1ExistsError,
  SkuNotFoundError,
} from '../errors.js';
import { assertPositiveQty, quantizeQty } from '../state/inventory-policy.js';
import { canonicalGtin, GS1_DEFAULT_AIS, parseGs1 } from '../state/gs1-parse.js';
import type { SkuRecord } from '../views/sku-view.js';
import { def, type WorkspaceResolver } from './tool-def.js';

/**
 * GS1 解析与登记。
 * parse 只读：拆开码，并按已登记的 GTIN、商品条码、包装条码找到商品。
 * 没登记的合法商品码是新码，不抛错。
 * bind 把规范形 GTIN 记到商品上。已有的码拒绝。模块关闭时两个工具都拒绝。
 */

export interface Gs1ParseResult {
  ok: boolean;
  kind: 'gs1' | 'plain' | 'invalid';
  reason?: string;
  gtin?: string;
  batchNo?: string;
  expiry?: string;
  serial?: string;
  count?: number;
  countFromCode?: boolean;
  qtyPerCode?: number;
  /** 按 unit 计。unit 为空时是基本单位。 */
  quantity?: number;
  unit?: string;
  skuCode?: string;
  skuName?: string;
  archived?: boolean;
  bound?: boolean;
  fresh?: boolean;
}

interface Gs1Hit {
  sku: SkuRecord;
  qtyPerCode: number;
  unit: string;
}

function gs1On(ws: WmsWorkspace): boolean {
  return ws.profile.getSnapshot().modules['module.gs1']?.enabled === true;
}

export function readGs1Ais(ws: WmsWorkspace): string[] {
  const raw = ws.profile.getSnapshot().modules['module.gs1']?.settings?.aiIdentifiers;
  if (!Array.isArray(raw)) return [...GS1_DEFAULT_AIS];
  const ais = raw.filter((item): item is string => typeof item === 'string' && /^\d{2,4}$/.test(item));
  return ais;
}

function sameGtin(code: string, gtin: string): boolean {
  return canonicalGtin(code) === gtin;
}

function findHit(ws: WmsWorkspace, gtin: string): Gs1Hit | 'ambiguous' | undefined {
  const bound = ws.gtins.byGtin(gtin);
  if (bound) {
    const sku = ws.skus.byId(bound.skuId);
    if (!sku) return undefined;
    return { sku, qtyPerCode: bound.qtyPerCode, unit: '' };
  }
  const hits: Gs1Hit[] = [];
  for (const sku of ws.skus.list()) {
    if (sku.barcode && sameGtin(sku.barcode, gtin)) {
      hits.push({ sku, qtyPerCode: 1, unit: '' });
    }
    for (const [unit, code] of Object.entries(sku.packageBarcodes ?? {})) {
      if (!sameGtin(code, gtin)) continue;
      if (!sku.packages?.some((pkg) => pkg.unit === unit)) continue;
      const ratio = sku.packages.find((pkg) => pkg.unit === unit)?.ratio ?? 1;
      hits.push({ sku, qtyPerCode: ratio, unit });
    }
  }
  const ids = new Set(hits.map((hit) => hit.sku.id));
  if (ids.size > 1) return 'ambiguous';
  if (hits.length > 1) return 'ambiguous';
  return hits[0];
}

function barcodeOwner(ws: WmsWorkspace, gtin: string, skuId: string): string | undefined {
  for (const sku of ws.skus.list()) {
    if (sku.id === skuId) continue;
    if (sku.barcode && sameGtin(sku.barcode, gtin)) return sku.skuCode;
    for (const code of Object.values(sku.packageBarcodes ?? {})) {
      if (sameGtin(code, gtin)) return sku.skuCode;
    }
  }
  return undefined;
}

export function createGs1Tools(resolveWorkspace: WorkspaceResolver): ToolDefinition[] {
  const parse: ToolDefinition<{ barcode: string }> = {
    id: 'wms.gs1.parse',
    label: '解析条码',
    description:
      '解析一串条码。GS1-128 或带应用标识符的码拆出商品码、批次、效期、数量；8/12/13/14 位且校验位正确的数字按 GTIN 匹配商品。不是 GS1 时说明按普通文本处理。没登记过的商品码标成新码，不写档案。模块关闭时拒绝。',
    parameters: {
      type: 'object',
      properties: {
        barcode: { type: 'string', description: '扫码枪读到的原始码串' },
      },
      required: ['barcode'],
    },
    permission: 'read',
    handler: (params, ctx) => {
      const ws = resolveWorkspace(ctx.workspaceId);
      ws.sync();
      if (!gs1On(ws)) throw new Gs1DisabledError();
      const barcode = params.barcode.trim();
      if (!barcode) throw new Gs1CodeError('条码是空的');
      const parsed = parseGs1(barcode, readGs1Ais(ws));
      if (!parsed.ok) return { ok: false, kind: parsed.kind, reason: parsed.reason } satisfies Gs1ParseResult;
      if (!parsed.gtin) {
        return {
          ok: true,
          kind: 'gs1',
          ...(parsed.batchNo ? { batchNo: parsed.batchNo } : {}),
          ...(parsed.expiry ? { expiry: parsed.expiry } : {}),
          ...(parsed.serial ? { serial: parsed.serial } : {}),
          count: parsed.count,
          countFromCode: parsed.countFromCode,
          bound: false,
          fresh: false,
        } satisfies Gs1ParseResult;
      }
      const hit = findHit(ws, parsed.gtin);
      if (hit === 'ambiguous') {
        return {
          ok: false,
          kind: 'invalid',
          reason: `GTIN ${parsed.gtin} 对上了多个商品`,
          gtin: parsed.gtin,
        } satisfies Gs1ParseResult;
      }
      const qtyPerCode = hit?.qtyPerCode ?? 1;
      const unit = hit?.unit ?? '';
      const quantity = unit ? parsed.count : quantizeQty(parsed.count * qtyPerCode);
      const base: Gs1ParseResult = {
        ok: true,
        kind: 'gs1',
        gtin: parsed.gtin,
        ...(parsed.batchNo ? { batchNo: parsed.batchNo } : {}),
        ...(parsed.expiry ? { expiry: parsed.expiry } : {}),
        ...(parsed.serial ? { serial: parsed.serial } : {}),
        count: parsed.count,
        countFromCode: parsed.countFromCode,
        qtyPerCode,
        quantity,
        unit,
        bound: Boolean(hit),
        fresh: !hit,
      };
      if (!hit) return base;
      return {
        ...base,
        skuCode: hit.sku.skuCode,
        skuName: hit.sku.name,
        archived: (hit.sku.status ?? 'active') === 'archived',
      };
    },
  };

  const bind: ToolDefinition<{ skuCode: string; gtin: string; qtyPerCode?: number }> = {
    id: 'wms.gs1.bind',
    label: '登记 GTIN',
    description:
      '把一个 GTIN 登记到商品上。gtin 是 8、12、13 或 14 位，校验位要正确，存成 14 位。qtyPerCode 是扫一次折多少基本单位，缺省 1。已登记的码、以及和别的商品条码相同的码会拒绝。模块关闭时拒绝。',
    parameters: {
      type: 'object',
      properties: {
        skuCode: { type: 'string', description: '商品编码' },
        gtin: { type: 'string', description: '要登记的 GTIN' },
        qtyPerCode: { type: 'number', description: '扫一次折多少基本单位。缺省 1' },
      },
      required: ['skuCode', 'gtin'],
    },
    permission: 'write',
    handler: (params, ctx) => {
      const ws = resolveWorkspace(ctx.workspaceId);
      ws.sync();
      if (!gs1On(ws)) throw new Gs1DisabledError();
      const sku = ws.skus.byCode(params.skuCode.trim());
      if (!sku) throw new SkuNotFoundError(params.skuCode.trim());
      const gtin = canonicalGtin(params.gtin);
      if (!gtin) throw new Gs1CodeError('GTIN 要是 8、12、13 或 14 位，并且校验位正确');
      const qtyPerCode = params.qtyPerCode === undefined ? 1 : assertPositiveQty(params.qtyPerCode, '每码件数');
      const existing = ws.gtins.byGtin(gtin);
      if (existing) {
        const owner = ws.skus.byId(existing.skuId);
        throw new Gs1ExistsError(gtin, owner?.skuCode ?? existing.skuId);
      }
      const other = barcodeOwner(ws, gtin, sku.id);
      if (other) throw new Gs1BarcodeConflictError(gtin, other);
      const gtinId = randomUUID();
      ctx.appendEvent(WMS_EVENT_TYPES.skuGtinBound, {
        gtinId,
        skuId: sku.id,
        skuCode: sku.skuCode,
        gtin,
        qtyPerCode,
      });
      return { gtinId, skuCode: sku.skuCode, gtin, qtyPerCode };
    },
  };

  return [def(parse), def(bind)];
}

import { randomUUID } from 'node:crypto';
import type { ToolDefinition } from '@one/core';
import { WMS_EVENT_TYPES } from '../events/catalog.js';
import {
  OrderAlreadyExistsError,
  PartnerKindMismatchError,
  PartnerNotFoundError,
  ReplenishDisabledError,
  ReplenishEmptyError,
  ReplenishNotShortError,
  ReplenishQtyError,
  SerialRequiredError,
  SkuNotFoundError,
} from '../errors.js';
import { listReplenishmentSuggestions } from '../queries/replenish-queries.js';
import { allocateCode } from '../numbering/allocate.js';
import { assertPositiveQty, QTY_EPS } from '../state/inventory-policy.js';
import { serialEnabled } from '../state/serial-policy.js';
import { def, type WorkspaceResolver } from './tool-def.js';

/**
 * 补货开单（module.replenish）。
 *
 * 不调用 wms.order.create：工具处理器里再进工具总线没有先例，也容易和锁缠在一起。
 * 自己追加 orderCreated。单据是普通入库（created），收货仍走原有的加库存转移。
 * 标记只写在这条事件上，wms.order.create 不能带出补货标记。
 */
export function createReplenishTools(resolveWorkspace: WorkspaceResolver): ToolDefinition[] {
  const replenishCreate: ToolDefinition<{
    skuCodes?: string[];
    lines?: { skuCode: string; quantity: number }[];
    partnerCode?: string;
    note?: string;
    orderNo?: string;
  }> = {
    id: 'wms.replenish.create',
    label: '按缺口开入库单',
    description:
      '按安全库存缺口开一张入库单。缺口 = 安全库存 − 可用量（余量 − 冻结 − 拣货占用）− 尚未收货的入库数量（状态为已创建或已预报）。可用量已经低于安全库存、但在途入库已经盖住缺口的商品不会再开。不传 lines 也不传 skuCodes 时，一张单盖住全部缺口，每行数量就是建议数。skuCodes 只补这些编码，数量仍是建议数；重复编码会合并；空数组拒绝。lines 按行指定数量，每行必须是正数且不能超过该商品当前缺口；空数组拒绝。lines 和 skuCodes 只能传一个。没有缺口、或传入的编码没有缺口时拒绝且不产生事件。未知编码拒绝。可选 partnerCode（供应商）、note（缺省「补货」）、orderNo（不传或空着按入库单编号规则生成）。开出的是普通入库单（状态已创建，行落在默认库位和默认批次），收货时才加库存。停用 module.replenish 后本工具拒绝；低库存预警仍可用；已经开出的入库单仍可收货。',
    permission: 'write',
    parameters: {
      type: 'object',
      properties: {
        skuCodes: {
          type: 'array',
          description: '只补这些 SKU 编码，数量用建议数。不传 = 全部有缺口的商品。空数组拒绝。不能和 lines 一起传。',
          items: { type: 'string' },
        },
        lines: {
          type: 'array',
          description:
            '按行指定补货数量。每行 { skuCode, quantity }，quantity 为正数且不能超过该商品当前缺口。空数组拒绝。不能和 skuCodes 一起传。',
          items: { type: 'object' },
        },
        partnerCode: { type: 'string', description: '供应商编码（可选）。入库单只能关联供应商。' },
        note: { type: 'string', description: '备注（可选，缺省「补货」）' },
        orderNo: { type: 'string', description: '单据号（可选。不传或空着按入库单编号规则生成）' },
      },
      required: [],
    },
    handler: (params, ctx) => {
      const ws = resolveWorkspace(ctx.workspaceId);
      ws.sync();
      if (ws.profile.getSnapshot().modules['module.replenish']?.enabled !== true) {
        throw new ReplenishDisabledError();
      }

      const lines = parseLines(params.lines);
      const skuCodes = parseSkuCodes(params.skuCodes);
      if (lines && skuCodes) throw new Error('TOOL_REJECTED: lines 和 skuCodes 只能传一个');

      const suggestions = listReplenishmentSuggestions(ws);
      const byCode = new Map(suggestions.map((row) => [row.skuCode, row]));
      let chosen: { skuCode: string; quantity: number }[];
      if (lines) {
        if (lines.length === 0) throw new ReplenishEmptyError();
        for (const line of lines) {
          if (!ws.skus.byCode(line.skuCode)) throw new SkuNotFoundError(line.skuCode);
        }
        if (serialEnabled(ws)) {
          for (const line of lines) {
            if (ws.skus.byCode(line.skuCode)?.serialTracked) throw new SerialRequiredError(line.skuCode);
          }
        }
        chosen = [];
        for (const line of lines) {
          const row = byCode.get(line.skuCode);
          if (!row) throw new ReplenishNotShortError(line.skuCode);
          if (line.quantity > row.suggestedQty + QTY_EPS) throw new ReplenishQtyError(line.skuCode, row.suggestedQty);
          chosen.push({ skuCode: line.skuCode, quantity: line.quantity });
        }
      } else if (skuCodes) {
        if (skuCodes.length === 0) throw new ReplenishEmptyError();
        for (const code of skuCodes) {
          if (!ws.skus.byCode(code)) throw new SkuNotFoundError(code);
        }
        if (serialEnabled(ws)) {
          for (const code of skuCodes) {
            if (ws.skus.byCode(code)?.serialTracked) throw new SerialRequiredError(code);
          }
        }
        chosen = skuCodes.map((code) => {
          const row = byCode.get(code);
          if (!row) throw new ReplenishNotShortError(code);
          return { skuCode: row.skuCode, quantity: row.suggestedQty };
        });
      } else {
        chosen = suggestions
          .filter((row) => !serialEnabled(ws) || !ws.skus.byCode(row.skuCode)?.serialTracked)
          .map((row) => ({ skuCode: row.skuCode, quantity: row.suggestedQty }));
      }
      chosen.sort((a, b) => b.quantity - a.quantity || a.skuCode.localeCompare(b.skuCode));
      if (chosen.length === 0) throw new ReplenishEmptyError();

      let partnerId: string | undefined;
      const partnerCode = typeof params.partnerCode === 'string' ? params.partnerCode.trim() : '';
      if (partnerCode) {
        const partner = ws.partners.byCode(partnerCode);
        if (!partner) throw new PartnerNotFoundError(partnerCode);
        if (partner.kind !== 'supplier') {
          throw new PartnerKindMismatchError(partner.partnerCode, partner.kind, 'in');
        }
        partnerId = partner.id;
      }

      const orderNo = allocateCode(ws, 'order.in', params.orderNo);
      if (ws.orders.byNo(orderNo)) throw new OrderAlreadyExistsError(orderNo);

      const note = typeof params.note === 'string' && params.note.trim() ? params.note.trim() : '补货';
      const orderId = randomUUID();
      ctx.appendEvent(WMS_EVENT_TYPES.orderCreated, {
        orderId,
        orderNo,
        direction: 'in',
        partnerId,
        replenishment: true,
        lines: chosen.map((row) => ({
          skuId: ws.skus.byCode(row.skuCode)!.id,
          quantity: row.quantity,
        })),
        note,
      });
      ws.sync();
      return {
        orderId,
        orderNo,
        state: 'created' as const,
        lines: chosen.map((row) => ({ skuCode: row.skuCode, quantity: row.quantity })),
      };
    },
  };

  return [def(replenishCreate)];
}

/** 缺省或非数组留给调用方；空串去掉；重复编码只留第一次。 */
function parseSkuCodes(raw: unknown): string[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) throw new Error('TOOL_REJECTED: skuCodes 必须是数组');
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') throw new Error('TOOL_REJECTED: skuCodes 每项必须是字符串');
    const code = item.trim();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    out.push(code);
  }
  return out;
}

/** 缺省留给调用方。空数组保留，交给调用方报没有缺口。数量必须是正数。 */
function parseLines(raw: unknown): { skuCode: string; quantity: number }[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) throw new Error('TOOL_REJECTED: lines 必须是数组');
  const out: { skuCode: string; quantity: number }[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < raw.length; index += 1) {
    const item = raw[index];
    if (!item || typeof item !== 'object') throw new Error(`TOOL_REJECTED: 第 ${index + 1} 行必须是对象`);
    const record = item as { skuCode?: unknown; quantity?: unknown };
    if (typeof record.skuCode !== 'string' || !record.skuCode.trim()) {
      throw new Error(`TOOL_REJECTED: 第 ${index + 1} 行要有 SKU 编码`);
    }
    const skuCode = record.skuCode.trim();
    if (seen.has(skuCode)) throw new Error(`TOOL_REJECTED: lines 里 SKU ${skuCode} 重复`);
    seen.add(skuCode);
    out.push({ skuCode, quantity: assertPositiveQty(record.quantity, `SKU ${skuCode} 的补货数量`) });
  }
  return out;
}



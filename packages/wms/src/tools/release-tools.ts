import type { ToolDefinition } from '@one/core';
import type { WmsWorkspace } from '../wms.js';
import { WMS_EVENT_TYPES } from '../events/catalog.js';
import {
  OrderNotFoundError,
  ReleaseDisabledError,
  ReleaseOrderError,
  ReleasePartialError,
  ReleaseShortError,
  ReleaseStateError,
} from '../errors.js';
import {
  consumeRelease,
  emptyConsumption,
  flushPendingRelease,
  orderPriority,
  pendingReleaseOrders,
  readReleaseSettings,
  releaseEnabled,
  releaseGaps,
  releaseShort,
  shortText,
  type ReleaseGapLine,
} from '../state/release-atp.js';
import { def, type WorkspaceResolver } from './tool-def.js';

export interface ReleaseOrderView {
  orderNo: string;
  priority: number;
  ok: boolean;
  lines: ReleaseGapLine[];
}

export interface ReleaseRunResult {
  released: string[];
  skipped: { orderNo: string; lines: ReleaseGapLine[] }[];
  /** true = 模块已关，待释放的单不看可用量，直接放到已释放 */
  flushed: boolean;
}

/**
 * 订单释放。
 * check 只读。run 整单放行到已释放，不写占用、不扣库存。
 * 指定单号且不够时拒绝；不指定时跳过不够的，继续放后面的。
 * 模块关闭时，run 把还在待释放的单全部放到已释放。
 */

export function createReleaseTools(resolveWorkspace: WorkspaceResolver): ToolDefinition[] {
  const releaseCheck: ToolDefinition<{ orderNo?: string }> = {
    id: 'wms.release.check',
    label: '查释放缺口',
    description:
      '查待释放出库单的可承诺量。orderNo 缺省查全部待释放单。每行返回数量、可用量和缺口。只读，不放行。模块关闭时拒绝。',
    parameters: {
      type: 'object',
      properties: {
        orderNo: { type: 'string', description: '出库单号。缺省查全部待释放单' },
      },
    },
    permission: 'read',
    handler: (params, ctx) => {
      const ws = resolveWorkspace(ctx.workspaceId);
      ws.sync();
      if (!releaseEnabled(ws)) throw new ReleaseDisabledError();
      const orders = targetOrders(ws, params.orderNo);
      const used = emptyConsumption();
      const rows: ReleaseOrderView[] = [];
      for (const order of orders) {
        const lines = releaseGaps(ws, order, used);
        rows.push({ orderNo: order.orderNo, priority: orderPriority(order), ok: !releaseShort(lines), lines });
        if (!releaseShort(lines)) consumeRelease(ws, order, used);
      }
      return { orders: rows };
    },
  };

  const releaseRun: ToolDefinition<{ orderNo?: string }> = {
    id: 'wms.release.run',
    label: '执行释放',
    description:
      '按可承诺量把待释放的出库单放到已释放。不占库存，也不扣库存。orderNo 给了只放那一张，不够就拒绝且状态不变。不给则按优先级从高到低放，不够的跳过并留在待释放。部分释放开着时拒绝（还不能拆行）。模块关闭时，把还在待释放的单全部放到已释放，不看可用量。',
    parameters: {
      type: 'object',
      properties: {
        orderNo: { type: 'string', description: '指定放行的出库单号。缺省按队列批量放' },
      },
    },
    permission: 'write',
    handler: (params, ctx) => {
      const ws = resolveWorkspace(ctx.workspaceId);
      ws.sync();
      if (!releaseEnabled(ws)) {
        const released = flushPendingRelease(ws, ctx);
        return { released, skipped: [], flushed: true } satisfies ReleaseRunResult;
      }
      if (readReleaseSettings(ws).partial) throw new ReleasePartialError();
      const specified = readOrderNo(params.orderNo);
      const orders = specified ? [requirePending(ws, specified)] : pendingReleaseOrders(ws);
      const used = emptyConsumption();
      const released: string[] = [];
      const skipped: { orderNo: string; lines: ReleaseGapLine[] }[] = [];
      const passing: typeof orders = [];
      for (const order of orders) {
        const lines = releaseGaps(ws, order, used);
        if (releaseShort(lines)) {
          if (specified) throw new ReleaseShortError(order.orderNo, shortText(lines));
          skipped.push({ orderNo: order.orderNo, lines });
          continue;
        }
        consumeRelease(ws, order, used);
        passing.push(order);
        released.push(order.orderNo);
      }
      if (passing.length > 0) {
        ws.runAtomic(() => {
          for (const order of passing) {
            ctx.appendEvent(WMS_EVENT_TYPES.orderStateChanged, {
              orderId: order.id,
              orderNo: order.orderNo,
              direction: 'out',
              from: 'pending_release',
              to: 'released',
            });
          }
        });
        ws.sync();
      }
      return { released, skipped, flushed: false } satisfies ReleaseRunResult;
    },
  };

  return [def(releaseCheck), def(releaseRun)];
}

function readOrderNo(raw: unknown): string {
  if (raw === undefined || raw === null) return '';
  if (typeof raw !== 'string') throw new Error('TOOL_REJECTED: 出库单号要是文字');
  return raw.trim();
}

function targetOrders(ws: WmsWorkspace, raw: unknown) {
  const orderNo = readOrderNo(raw);
  if (!orderNo) return pendingReleaseOrders(ws);
  return [requirePending(ws, orderNo)];
}

function requirePending(ws: WmsWorkspace, orderNo: string) {
  const order = ws.orders.byNo(orderNo);
  if (!order) throw new OrderNotFoundError(orderNo);
  if (order.direction !== 'out') throw new ReleaseOrderError(orderNo);
  if (order.state !== 'pending_release') throw new ReleaseStateError(orderNo);
  return order;
}

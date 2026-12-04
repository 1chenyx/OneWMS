import { randomUUID } from 'node:crypto';
import { evalWhenCondition, type ToolDefinition, type WhenInput } from '@one/core';
import { batchedToPickingEffects, effectsMatch, orderWhenBag } from '../state/order-when.js';
import type { WmsWorkspace } from '../wms.js';
import { WMS_EVENT_TYPES } from '../events/catalog.js';
import {
  BatchDisabledError,
  BatchEffectSplitError,
  BatchExistsError,
  BatchMembersMovedError,
  BatchNoOrdersError,
  BatchNotFoundError,
  BatchNotOpenError,
  BatchOrderStateError,
  BatchOrderTakenError,
  BatchPickUnavailableError,
  BatchTooManyError,
  BatchWaveConflictError,
  OrderNotFoundError,
  PickingExistsError,
  PickingNoOrdersError,
  ReleaseRequiredError,
  WorkflowNotFoundError,
} from '../errors.js';
import { allocateCode } from '../numbering/allocate.js';
import { readWmsSettings } from '../config/wms-settings.js';
import { resolveTransitionEffect } from '../state/inventory-effect.js';
import { assertOutboundBuckets, type OutboundBucketLine } from '../state/outbound-guards.js';
import { orderOwnerId, ownerIdOf } from '../state/owner-policy.js';
import { planReservations } from '../state/reservation.js';
import { assertTransition, WORKFLOW_BY_DIRECTION } from '../state/order-state-machine.js';
import { getBatch } from '../queries/batch-queries.js';
import { buildPickingLines } from './picking-tools.js';
import { def, type WorkspaceResolver } from './tool-def.js';

/**
 * 分播把多张已创建或已释放的出库单收成一批，按勾选顺序分格口。
 * create：生成批次号，各单进入已分播，不动库存。
 * pick：整批转入拣货中，并生成一张拣货单。数量按库位加总后一起验库存。
 * cancel：还没拣的批次解散，已分播的单回到组批前。
 */

export function createBatchTools(resolveWorkspace: WorkspaceResolver): ToolDefinition[] {
  const batchCreate: ToolDefinition<{ orderNos: string[]; note?: string; batchNo?: string }> = {
    id: 'wms.batch.create',
    label: '组成分播',
    description:
      '把一张或多张可以分播的出库单组成一个播种批次，按勾选顺序分配格口（第一张是格口 1）。订单释放关着时收「已创建」，开着时收「已释放」。给出批次号，各单进入已分播，库存不动。已经在波次或其他分播批次里的单不能再分。分播开着时不能用 wms.order.transition 直接改成已分播。参数：orderNos（出库单号数组，至少一张）、note（可选）、batchNo（可选，不传或空着按编号规则 batch 生成）。张数不能超过格口上限和单数上限里更小的那个。',
    permission: 'write',
    parameters: {
      type: 'object',
      properties: {
        orderNos: { type: 'array', items: { type: 'string' }, description: '要放进同一批的出库单号，顺序就是格口顺序' },
        note: { type: 'string', description: '备注（可选）' },
        batchNo: { type: 'string', description: '批次号（可选。不传或空着按编号规则生成）' },
      },
      required: ['orderNos'],
    },
    handler: (params, ctx) => {
      const ws = resolveWorkspace(ctx.workspaceId);
      ws.sync();
      assertBatchOn(ws);
      const orderNos = uniqueOrderNos(params.orderNos);
      const limit = binLimit(ws);
      if (orderNos.length > limit) throw new BatchTooManyError(orderNos.length, limit);
      const batchId = randomUUID();
      const batchNo = allocateCode(ws, 'batch', params.batchNo);
      if (ws.batches.byNo(batchNo)) throw new BatchExistsError(batchNo);
      const orders = orderNos.map((orderNo, index) => {
        const order = ws.orders.byNo(orderNo);
        if (!order) throw new OrderNotFoundError(orderNo);
        const wave = ws.waves.activeForOrder(order.id);
        if (wave) throw new BatchWaveConflictError(orderNo, wave.waveNo);
        const taken = ws.batches.activeForOrder(order.id);
        if (taken) throw new BatchOrderTakenError(orderNo, taken.batchNo);
        if (order.direction !== 'out' || (order.state !== 'created' && order.state !== 'released')) {
          throw new BatchOrderStateError(orderNo, order.direction === 'out' ? order.state : '入库单');
        }
        if (order.state === 'created' && ws.profile.getSnapshot().modules['module.release']?.enabled === true) {
          throw new ReleaseRequiredError(orderNo);
        }
        return { order, binNo: index + 1 };
      });
      ws.runAtomic(() => {
        ctx.appendEvent(WMS_EVENT_TYPES.batchCreated, {
          batchId,
          batchNo,
          orders: orders.map((row) => ({ orderId: row.order.id, orderNo: row.order.orderNo, binNo: row.binNo })),
          note: params.note,
        });
        for (const row of orders) {
          ctx.appendEvent(WMS_EVENT_TYPES.orderStateChanged, {
            orderId: row.order.id,
            orderNo: row.order.orderNo,
            direction: 'out',
            from: row.order.state,
            to: 'batched',
          });
        }
      });
      ws.sync();
      return {
        batchId,
        batchNo,
        state: 'open',
        orderNos: orders.map((row) => row.order.orderNo),
        bins: orders.map((row) => ({ binNo: row.binNo, orderNo: row.order.orderNo })),
      };
    },
  };

  const batchPick: ToolDefinition<{ batchNo: string; pickingNo?: string }> = {
    id: 'wms.batch.pick',
    label: '开始分播',
    description:
      '把一个未拣分播批次里的全部出库单一起转入拣货中，并生成一张拣货单。库存按这几张单加总后预检，不够则整批不动。拣货开着才用这一步。参数：batchNo、pickingNo（可选）。',
    permission: 'write',
    parameters: {
      type: 'object',
      properties: {
        batchNo: { type: 'string' },
        pickingNo: { type: 'string', description: '拣货单号（可选。不传或空着按编号规则生成）' },
      },
      required: ['batchNo'],
    },
    handler: (params, ctx) => {
      const ws = resolveWorkspace(ctx.workspaceId);
      ws.sync();
      const batch = ws.batches.byNo(params.batchNo);
      if (!batch) throw new BatchNotFoundError(params.batchNo);
      if (batch.state !== 'open') throw new BatchNotOpenError(batch.batchNo, batch.state);
      if (ws.profile.getSnapshot().modules['module.picking']?.enabled !== true) {
        throw new BatchPickUnavailableError(batch.batchNo);
      }
      const orders = members(ws, batch.id);
      const moved = orders.filter((order) => order.state !== 'batched');
      if (moved.length > 0) {
        throw new BatchMembersMovedError(batch.batchNo, moved.map((order) => order.orderNo).join('、'));
      }
      const snapshot = ws.profile.getSnapshot();
      const workflow = snapshot.workflows[WORKFLOW_BY_DIRECTION.out];
      if (!workflow) throw new WorkflowNotFoundError('out');
      for (const order of orders) {
        const active = workflow.transitions.filter((edge) =>
          evalWhenCondition(edge.when, snapshot.modules, orderWhenBag(order)),
        );
        assertTransition(active, 'out', order.state, 'picking');
      }
      const effects = batchedToPickingEffects(
        workflow.transitions,
        orders.map((order) => orderWhenBag(order)),
        (when, fields) => evalWhenCondition(when as WhenInput | undefined, snapshot.modules, fields),
      );
      if (!effectsMatch(effects)) throw new BatchEffectSplitError(batch.batchNo);
      const resolved = resolveTransitionEffect('out', 'picking', effects[0], readWmsSettings(ws));
      const demand: OutboundBucketLine[] = [];
      for (const order of orders) {
        for (const line of ws.orders.lines(order.id)) {
          demand.push({
            skuId: line.skuId,
            locationId: line.locationId,
            batchNo: line.batchNo,
            quantity: line.quantity,
            ownerId: orderOwnerId(order),
          });
        }
      }
      if (resolved.checkAvailability) {
        assertOutboundBuckets(ws, mergeBuckets(demand), orders.map((order) => order.id), { wholePallets: true });
      }
      const reserves = orders.flatMap((order) =>
        resolved.checkAvailability && !resolved.post ? planReservations(ws, order, ws.orders.lines(order.id)) : [],
      );
      const pickingId = randomUUID();
      const pickingNo = allocateCode(ws, 'picking', params.pickingNo);
      if (ws.pickings.byNo(pickingNo)) throw new PickingExistsError(pickingNo);
      const lines = buildPickingLines(
        ws,
        pickingId,
        orders.map((order) => order.orderNo),
        'batched',
      );
      if (lines.length === 0) throw new PickingNoOrdersError();
      lines.sort(
        (a, b) =>
          a.suggestedLocationCode.localeCompare(b.suggestedLocationCode) ||
          a.skuCode.localeCompare(b.skuCode) ||
          a.orderNo.localeCompare(b.orderNo),
      );
      ws.runAtomic(() => {
        for (const order of orders) {
          ctx.appendEvent(WMS_EVENT_TYPES.orderStateChanged, {
            orderId: order.id,
            orderNo: order.orderNo,
            direction: 'out',
            from: 'batched',
            to: 'picking',
          });
        }
        for (const reserve of reserves) ctx.appendEvent(WMS_EVENT_TYPES.inventoryReserved, reserve);
        ctx.appendEvent(WMS_EVENT_TYPES.pickingCreated, {
          pickingId,
          pickingNo,
          lines,
          note: batch.note ?? undefined,
        });
        ctx.appendEvent(WMS_EVENT_TYPES.batchStateChanged, {
          batchId: batch.id,
          batchNo: batch.batchNo,
          from: 'open',
          to: 'picking',
          pickingNo,
        });
      });
      ws.sync();
      return {
        batchNo: batch.batchNo,
        state: 'picking',
        pickingNo,
        orderNos: orders.map((order) => order.orderNo),
        lineCount: lines.length,
      };
    },
  };

  const batchCancel: ToolDefinition<{ batchNo: string }> = {
    id: 'wms.batch.cancel',
    label: '取消分播',
    description:
      '取消一个还没拣的分播批次。还停在已分播的出库单回到组批前：订单释放开着回到已释放，否则回到已创建。已经拣货、发货或离开已分播的单不能靠取消分播回退。',
    permission: 'write',
    parameters: {
      type: 'object',
      properties: { batchNo: { type: 'string' } },
      required: ['batchNo'],
    },
    handler: (params, ctx) => {
      const ws = resolveWorkspace(ctx.workspaceId);
      ws.sync();
      const batch = ws.batches.byNo(params.batchNo);
      if (!batch) throw new BatchNotFoundError(params.batchNo);
      if (batch.state !== 'open') throw new BatchNotOpenError(batch.batchNo, batch.state);
      const orders = members(ws, batch.id);
      const stuck = orders.filter((order) => order.state !== 'batched' && order.state !== 'canceled');
      if (stuck.length > 0) {
        throw new BatchMembersMovedError(batch.batchNo, stuck.map((order) => order.orderNo).join('、'));
      }
      const back = orders.filter((order) => order.state === 'batched');
      ws.runAtomic(() => {
        const backTo = ws.profile.getSnapshot().modules['module.release']?.enabled === true ? 'released' : 'created';
        for (const order of back) {
          ctx.appendEvent(WMS_EVENT_TYPES.orderStateChanged, {
            orderId: order.id,
            orderNo: order.orderNo,
            direction: 'out',
            from: 'batched',
            to: backTo,
          });
        }
        ctx.appendEvent(WMS_EVENT_TYPES.batchStateChanged, {
          batchId: batch.id,
          batchNo: batch.batchNo,
          from: 'open',
          to: 'canceled',
        });
      });
      ws.sync();
      return { batchNo: batch.batchNo, state: 'canceled', orderNos: back.map((order) => order.orderNo) };
    },
  };

  const batchQuery: ToolDefinition<{ batchNo?: string }> = {
    id: 'wms.batch.query',
    label: '查询分播',
    description:
      '查分播批次。给 batchNo 返回这一批的出库单、格口，以及按库位、商品、批次加总并标明格口的拣货清单。不给则返回全部分播批次。纯读，不落事件。',
    permission: 'read',
    parameters: {
      type: 'object',
      properties: { batchNo: { type: 'string' } },
    },
    handler: (params, ctx) => {
      const ws = resolveWorkspace(ctx.workspaceId);
      ws.sync();
      if (params.batchNo) {
        const batch = getBatch(ws, params.batchNo);
        if (!batch) throw new BatchNotFoundError(params.batchNo);
        return { batch };
      }
      return {
        batches: ws.batches.list().map((batch) => {
          const orders = ws.batches.orders(batch.id);
          return {
            ...batch,
            orderNos: orders.map((row) => row.orderNo),
            bins: orders.map((row) => ({ binNo: row.binNo, orderNo: row.orderNo })),
          };
        }),
      };
    },
  };

  return [def(batchCreate), def(batchPick), def(batchCancel), def(batchQuery)];
}

function assertBatchOn(ws: WmsWorkspace): void {
  if (ws.profile.getSnapshot().modules['module.batchpick']?.enabled !== true) throw new BatchDisabledError();
}

function binLimit(ws: WmsWorkspace): number {
  const raw = ws.profile.getSnapshot().modules['module.batchpick']?.settings ?? {};
  const maxOrders = clampInt(raw.maxOrders, 10, 2, 100);
  const maxBins = clampInt(raw.maxBins, 12, 2, 60);
  return Math.min(maxOrders, maxBins);
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function uniqueOrderNos(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new BatchNoOrdersError();
  const seen = new Set<string>();
  const orderNos: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string' || !item.trim()) throw new BatchNoOrdersError();
    const orderNo = item.trim();
    if (seen.has(orderNo)) throw new Error(`TOOL_REJECTED: 出库单 ${orderNo} 重复了`);
    seen.add(orderNo);
    orderNos.push(orderNo);
  }
  return orderNos;
}

function members(ws: WmsWorkspace, batchId: string) {
  return ws.batches.orders(batchId).map((row) => {
    const order = ws.orders.byId(row.orderId);
    if (!order) throw new OrderNotFoundError(row.orderNo);
    return order;
  });
}

function mergeBuckets(lines: readonly OutboundBucketLine[]): OutboundBucketLine[] {
  const merged = new Map<string, OutboundBucketLine>();
  for (const line of lines) {
    const key = `${ownerIdOf(line.ownerId)}\u0000${line.skuId}\u0000${line.locationId}\u0000${line.batchNo}`;
    const hit = merged.get(key);
    if (hit) {
      merged.set(key, { ...hit, quantity: hit.quantity + line.quantity });
      continue;
    }
    merged.set(key, { ...line });
  }
  return [...merged.values()];
}

import { randomUUID } from 'node:crypto';
import type { ToolDefinition } from '@one/core';
import { WMS_EVENT_TYPES } from '../events/catalog.js';
import {
  InsufficientStockError,
  OwnerAlreadyExistsError,
  OwnerArchivedError,
  OwnerNotFoundError,
  SkuNotFoundError,
} from '../errors.js';
import { allocateCode } from '../numbering/allocate.js';
import { assertOwnerEnabled, listOwners } from '../queries/owner-queries.js';
import { bucketLabel, QTY_EPS, assertPositiveQty, resolveBatch, resolveLocation } from '../state/inventory-policy.js';
import { ownerEventField, resolveWriteOwner } from '../state/owner-policy.js';
import { assertLocationsNotCounting } from '../state/stocktake-lock.js';
import { def, type WorkspaceResolver } from './tool-def.js';

/**
 * 货主档案（module.owner）。
 * 库存仍按事件流水记。本模块只增加货主这一维，默认停用。
 */
export function createOwnerTools(resolveWorkspace: WorkspaceResolver): ToolDefinition[] {
  const ownerCreate: ToolDefinition<{ ownerCode?: string; name?: string; note?: string }> = {
    id: 'wms.owner.create',
    label: '创建货主',
    description:
      '创建一个货主。ownerCode 全库唯一，不传或空着则按编号规则（owner）生成。name 缺省同编码。停用 module.owner 后本工具拒绝。归档后的编码不能再拿来开单。',
    permission: 'write',
    parameters: {
      type: 'object',
      properties: {
        ownerCode: { type: 'string', description: '货主编码（可选。不传或空着按编号规则生成）' },
        name: { type: 'string', description: '货主名称（可选，缺省同编码）' },
        note: { type: 'string', description: '备注（可选）' },
      },
      required: [],
    },
    handler: (params, ctx) => {
      const ws = resolveWorkspace(ctx.workspaceId);
      ws.sync();
      assertOwnerEnabled(ws);
      const ownerCode = allocateCode(ws, 'owner', params.ownerCode);
      if (ws.owners.byCode(ownerCode)) throw new OwnerAlreadyExistsError(ownerCode);
      const name = typeof params.name === 'string' && params.name.trim() ? params.name.trim() : ownerCode;
      const note = typeof params.note === 'string' && params.note.trim() ? params.note.trim() : undefined;
      const ownerId = randomUUID();
      ctx.appendEvent(WMS_EVENT_TYPES.ownerCreated, { ownerId, ownerCode, name, ...(note ? { note } : {}) });
      ws.sync();
      return { ownerId, ownerCode, name, status: 'active' as const };
    },
  };

  const ownerUpdate: ToolDefinition<{ ownerCode: string; name?: string; note?: string }> = {
    id: 'wms.owner.update',
    label: '更新货主',
    description: '更新货主的名称或备注。ownerCode 不可改。停用 module.owner 后本工具拒绝。归档状态用 wms.owner.archive。',
    permission: 'write',
    parameters: {
      type: 'object',
      properties: {
        ownerCode: { type: 'string', description: '货主编码' },
        name: { type: 'string', description: '新的名称' },
        note: { type: 'string', description: '新的备注。空字符串表示清空' },
      },
      required: ['ownerCode'],
    },
    handler: (params, ctx) => {
      const ws = resolveWorkspace(ctx.workspaceId);
      ws.sync();
      assertOwnerEnabled(ws);
      const ownerCode = typeof params.ownerCode === 'string' ? params.ownerCode.trim() : '';
      const owner = ownerCode ? ws.owners.byCode(ownerCode) : undefined;
      if (!owner) throw new OwnerNotFoundError(ownerCode || '(空)');
      const name = params.name === undefined ? undefined : String(params.name).trim();
      if (name === '') throw new Error('TOOL_REJECTED: name 不能为空字符串（不改就别传）');
      const note = params.note === undefined ? undefined : String(params.note).trim();
      if (name !== undefined || note !== undefined) {
        ctx.appendEvent(WMS_EVENT_TYPES.ownerUpdated, {
          ownerId: owner.id,
          ownerCode: owner.ownerCode,
          ...(name !== undefined ? { name } : {}),
          ...(note !== undefined ? { note: note || null } : {}),
        });
        ws.sync();
      }
      const next = ws.owners.byCode(owner.ownerCode)!;
      return { ownerId: next.id, ownerCode: next.ownerCode, name: next.name, note: next.note, status: next.status };
    },
  };

  const ownerArchive: ToolDefinition<{ ownerCode: string; archived?: boolean }> = {
    id: 'wms.owner.archive',
    label: '归档货主',
    description:
      '归档或恢复货主。archived 缺省 true。归档后不能再被新的单据、调整或划转使用，名下已有库存保留。停用 module.owner 后本工具拒绝。',
    permission: 'write',
    parameters: {
      type: 'object',
      properties: {
        ownerCode: { type: 'string', description: '货主编码' },
        archived: { type: 'boolean', description: 'true 归档，false 恢复。缺省 true' },
      },
      required: ['ownerCode'],
    },
    handler: (params, ctx) => {
      const ws = resolveWorkspace(ctx.workspaceId);
      ws.sync();
      assertOwnerEnabled(ws);
      const ownerCode = typeof params.ownerCode === 'string' ? params.ownerCode.trim() : '';
      const owner = ownerCode ? ws.owners.byCode(ownerCode) : undefined;
      if (!owner) throw new OwnerNotFoundError(ownerCode || '(空)');
      const status = params.archived === false ? 'active' : 'archived';
      if (owner.status !== status) {
        ctx.appendEvent(WMS_EVENT_TYPES.ownerArchived, { ownerId: owner.id, ownerCode: owner.ownerCode, status });
        ws.sync();
      }
      return { ownerId: owner.id, ownerCode: owner.ownerCode, status };
    },
  };

  const ownerList: ToolDefinition<Record<string, never>> = {
    id: 'wms.owner.list',
    label: '货主清单',
    description: '列出货主（编码、名称、备注、是否归档）。停用 module.owner 后本工具拒绝。纯读，不产生事件。',
    permission: 'read',
    parameters: { type: 'object', properties: {}, required: [] },
    handler: (_params, ctx) => listOwners(resolveWorkspace(ctx.workspaceId)),
  };

  const ownerAssign: ToolDefinition<{
    skuCode: string;
    quantity: number;
    toOwnerCode: string;
    fromOwnerCode?: string;
    locationCode?: string;
    batchNo?: string;
  }> = {
    id: 'wms.owner.assign',
    label: '划转货主',
    description:
      '把某一桶的数量从一个货主划给另一个货主，库位和批次不变。fromOwnerCode 缺省是未归属。toOwnerCode 必须是在用的货主。数量不能超过源货主在该桶的余量。停用 module.owner 后本工具拒绝。这是把启用前的库存划进货主的入口。',
    permission: 'write',
    parameters: {
      type: 'object',
      properties: {
        skuCode: { type: 'string', description: 'SKU 编码' },
        quantity: { type: 'number', description: '划转数量（正数）' },
        toOwnerCode: { type: 'string', description: '划入的货主编码' },
        fromOwnerCode: { type: 'string', description: '划出的货主编码。不传表示未归属' },
        locationCode: { type: 'string', description: '库位编码（可选，缺省 DEFAULT）' },
        batchNo: { type: 'string', description: '批次（可选，缺省 DEFAULT）' },
      },
      required: ['skuCode', 'quantity', 'toOwnerCode'],
    },
    handler: (params, ctx) => {
      const ws = resolveWorkspace(ctx.workspaceId);
      ws.sync();
      assertOwnerEnabled(ws);
      const sku = ws.skus.byCode(params.skuCode);
      if (!sku) throw new SkuNotFoundError(params.skuCode);
      const quantity = assertPositiveQty(params.quantity, 'quantity');
      const loc = resolveLocation(ws, params.locationCode);
      const batch = resolveBatch(params.batchNo, undefined);
      assertLocationsNotCounting(ws, [loc.locationId]);
      const fromOwnerId = resolveWriteOwner(ws, params.fromOwnerCode, { allowUnassigned: true });
      const toOwnerId = resolveWriteOwner(ws, params.toOwnerCode);
      if (fromOwnerId === toOwnerId) throw new Error('TOOL_REJECTED: 划出和划入是同一个货主');
      const available = ws.inventory.quantityOf(sku.id, loc.locationId, batch.batchNo, fromOwnerId);
      if (available + QTY_EPS < quantity) {
        throw new InsufficientStockError(bucketLabel(sku.skuCode, loc.locationCode, batch.batchNo), -quantity, available);
      }
      const toOwner = ws.owners.byId(toOwnerId);
      if (!toOwner || toOwner.status === 'archived') throw new OwnerArchivedError(params.toOwnerCode);
      const reason = `owner:${toOwner.ownerCode}`;
      ws.runAtomic(() => {
        ctx.appendEvent(WMS_EVENT_TYPES.inventoryAdjusted, {
          skuId: sku.id,
          skuCode: sku.skuCode,
          delta: -quantity,
          reason,
          locationId: loc.locationId,
          locationCode: loc.locationCode,
          batchNo: batch.batchNo,
          ...ownerEventField(fromOwnerId),
        });
        ctx.appendEvent(WMS_EVENT_TYPES.inventoryAdjusted, {
          skuId: sku.id,
          skuCode: sku.skuCode,
          delta: quantity,
          reason,
          locationId: loc.locationId,
          locationCode: loc.locationCode,
          batchNo: batch.batchNo,
          ...ownerEventField(toOwnerId),
        });
      });
      ws.sync();
      return {
        skuCode: sku.skuCode,
        locationCode: loc.locationCode,
        batchNo: batch.batchNo,
        quantity,
        toOwnerCode: toOwner.ownerCode,
        balance: ws.inventory.quantityOf(sku.id, loc.locationId, batch.batchNo, toOwnerId),
      };
    },
  };

  return [def(ownerCreate), def(ownerUpdate), def(ownerArchive), def(ownerList), def(ownerAssign)];
}

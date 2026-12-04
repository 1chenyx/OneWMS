import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { OneCore, type PatchOp } from '@one/core';
import {
  DEFAULT_LOCATION_ID,
  OwnerDisabledError,
  OwnerRequiredError,
  WmsDomain,
  listInventorySlices,
  listInventorySummary,
  listInventorySummaryPage,
} from '../src/index.js';

/**
 * module.owner 默认关。关着时库存都在未归属，不能传货主。
 * 打开后入库、出库、冻结按货主隔开。未归属用 wms.owner.assign 划进去。
 */

let core: OneCore;
let ws: ReturnType<WmsDomain['workspace']>;

beforeEach(async () => {
  core = OneCore.open(':memory:');
  ws = WmsDomain.attach(core).workspace('ws-owner');
  await ws.tools.invoke('wms.sku.create', { skuCode: 'A-1', name: '螺丝' });
});

afterEach(() => {
  core.close();
});

function patch(ops: PatchOp[]): void {
  const { proposalId } = ws.profile.propose('user:tester', ops, '多货主测试');
  ws.profile.confirm(proposalId, 'user:tester');
}

function enableOwners(): void {
  patch([{ op: 'replace', path: '/modules/module.owner/enabled', value: true }]);
}

function qty(ownerId = ''): number {
  return ws.inventory.quantityOf(ws.skus.byCode('A-1')!.id, DEFAULT_LOCATION_ID, 'DEFAULT', ownerId);
}

describe('多货主', () => {
  it('默认关着：不能建货主，也不能在单据上写货主', async () => {
    expect(ws.profile.getSnapshot().modules['module.owner']?.enabled).toBe(false);
    await expect(ws.tools.invoke('wms.owner.create', { ownerCode: 'OW-1', name: '甲' })).rejects.toBeInstanceOf(
      OwnerDisabledError,
    );
    await expect(
      ws.tools.invoke('wms.order.create', {
        direction: 'in',
        ownerCode: 'OW-1',
        lines: [{ skuCode: 'A-1', quantity: 1 }],
      }),
    ).rejects.toBeInstanceOf(OwnerDisabledError);
    await ws.tools.invoke('wms.inventory.adjust', { skuCode: 'A-1', delta: 3, reason: '期初' });
    expect(qty()).toBe(3);
    expect(ws.orders.byNo(
      ((await ws.tools.invoke('wms.order.create', {
        direction: 'in',
        orderNo: 'IN-1',
        lines: [{ skuCode: 'A-1', quantity: 1 }],
      })) as { orderNo: string }).orderNo,
    )?.ownerId).toBeUndefined();
  });

  it('打开后入库记在指定货主，两个货主的数量互不占用', async () => {
    enableOwners();
    await ws.tools.invoke('wms.owner.create', { ownerCode: 'OW-A', name: '甲' });
    await ws.tools.invoke('wms.owner.create', { ownerCode: 'OW-B', name: '乙' });
    await expect(
      ws.tools.invoke('wms.inventory.adjust', { skuCode: 'A-1', delta: 4, reason: '期初' }),
    ).rejects.toBeInstanceOf(OwnerRequiredError);
    await ws.tools.invoke('wms.inventory.adjust', { skuCode: 'A-1', delta: 4, ownerCode: 'OW-A', reason: '期初' });
    await ws.tools.invoke('wms.inventory.adjust', { skuCode: 'A-1', delta: 9, ownerCode: 'OW-B', reason: '期初' });
    const a = ws.owners.byCode('OW-A')!.id;
    const b = ws.owners.byCode('OW-B')!.id;
    expect(qty(a)).toBe(4);
    expect(qty(b)).toBe(9);
    expect(qty()).toBe(0);

    await expect(
      ws.tools.invoke('wms.order.create', {
        direction: 'out',
        orderNo: 'OUT-A-SHORT',
        ownerCode: 'OW-A',
        lines: [{ skuCode: 'A-1', quantity: 5 }],
      }),
    ).rejects.toThrow(/库存不足/);
    await ws.tools.invoke('wms.order.create', {
      direction: 'out',
      orderNo: 'OUT-A',
      ownerCode: 'OW-A',
      lines: [{ skuCode: 'A-1', quantity: 4 }],
    });
    expect(ws.orders.byNo('OUT-A')?.ownerId).toBe(a);

    await ws.tools.invoke('wms.inventory.hold', { skuCode: 'A-1', quantity: 4, ownerCode: 'OW-A', reason: '隔离' });
    await expect(
      ws.tools.invoke('wms.order.create', {
        direction: 'out',
        orderNo: 'OUT-HELD',
        ownerCode: 'OW-A',
        lines: [{ skuCode: 'A-1', quantity: 1 }],
      }),
    ).rejects.toThrow(/冻结/);
    await ws.tools.invoke('wms.order.create', {
      direction: 'out',
      orderNo: 'OUT-B',
      ownerCode: 'OW-B',
      lines: [{ skuCode: 'A-1', quantity: 9 }],
    });
    expect(ws.orders.byNo('OUT-B')?.state).toBe('created');

    const rows = listInventorySummary(ws);
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ skuCode: 'A-1', ownerCode: 'OW-A', quantity: 4 }),
        expect.objectContaining({ skuCode: 'A-1', ownerCode: 'OW-B', quantity: 9 }),
      ]),
    );
    const onlyA = listInventorySummaryPage(ws, { ownerCode: 'OW-A', limit: 10, offset: 0 });
    expect(onlyA.rows.map((row) => row.ownerCode)).toEqual(['OW-A']);
    const onlyB = listInventorySlices(ws, { view: 'sku', ownerCode: 'OW-B', limit: 10, offset: 0 });
    expect(onlyB.rows.map((row) => row.ownerCode)).toEqual(['OW-B']);
  });

  it('启用前的未归属库存可以划给货主', async () => {
    await ws.tools.invoke('wms.inventory.adjust', { skuCode: 'A-1', delta: 10, reason: '期初' });
    enableOwners();
    await ws.tools.invoke('wms.owner.create', { ownerCode: 'OW-A', name: '甲' });
    await ws.tools.invoke('wms.owner.assign', { skuCode: 'A-1', quantity: 4, toOwnerCode: 'OW-A' });
    expect(qty()).toBe(6);
    expect(qty(ws.owners.byCode('OW-A')!.id)).toBe(4);
  });

  it('分配只看同一货主的批次', async () => {
    enableOwners();
    await ws.tools.invoke('wms.owner.create', { ownerCode: 'OW-A', name: '甲' });
    await ws.tools.invoke('wms.owner.create', { ownerCode: 'OW-B', name: '乙' });
    patch([{ op: 'replace', path: '/modules/core.wms/settings/defaultAllocation', value: 'fifo' }]);
    await ws.tools.invoke('wms.inventory.adjust', {
      skuCode: 'A-1',
      delta: 5,
      batchNo: 'OLD',
      ownerCode: 'OW-B',
      reason: '乙的旧批',
    });
    await ws.tools.invoke('wms.inventory.adjust', {
      skuCode: 'A-1',
      delta: 5,
      batchNo: 'NEW',
      ownerCode: 'OW-A',
      reason: '甲的新批',
    });
    await ws.tools.invoke('wms.order.create', {
      direction: 'out',
      orderNo: 'OUT-FIFO',
      ownerCode: 'OW-A',
      lines: [{ skuCode: 'A-1', quantity: 5 }],
    });
    const line = ws.orders.lines(ws.orders.byNo('OUT-FIFO')!.id)[0];
    expect(line?.batchNo).toBe('NEW');
  });
});

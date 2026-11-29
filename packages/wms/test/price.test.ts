import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { OneCore, type EventEnvelope, type PatchOp } from '@one/core';
import {
  IntegrationQueue,
  listInventorySummary,
  listInventorySummaryPage,
  PriceDisabledError,
  PriceInvalidError,
  WmsDomain,
  withOrderLines,
} from '../src/index.js';
import { buildOutboundSnapshot } from '../src/integration/snapshot.js';
import { allowDirectShip } from './direct-ship.js';

/**
 * module.price：标准成本价和售价。
 * 单据行单价是基本单位的快照。金额 = 基本数量 × 单价，四舍五入到分。
 * 关掉之后拒绝再写价格，已经记下的价格留着，新单不再带价。
 */

let core: OneCore;
let ws: ReturnType<WmsDomain['workspace']>;

beforeEach(() => {
  core = OneCore.open(':memory:');
  ws = WmsDomain.attach(core).workspace('ws-price');
});

afterEach(() => {
  core.close();
});

function disablePrice(): void {
  const patch: PatchOp[] = [{ op: 'replace', path: '/modules/module.price/enabled', value: false }];
  const { proposalId } = ws.profile.propose('user:tester', patch, '关掉价格');
  ws.profile.confirm(proposalId, 'user:tester');
}

function setFifo(): void {
  const patch: PatchOp[] = [{ op: 'replace', path: '/modules/core.wms/settings/defaultAllocation', value: 'fifo' }];
  const { proposalId } = ws.profile.propose('user:tester', patch, '先进先出');
  ws.profile.confirm(proposalId, 'user:tester');
}

describe('module.price', () => {
  it('成本价和售价能写、能改、能清空，0 是有效价格，重放后还在', async () => {
    await ws.tools.invoke('wms.sku.create', {
      skuCode: 'A-1',
      name: '螺丝',
      costPrice: 1.23456,
      salePrice: 0,
    });
    expect(ws.skus.byCode('A-1')).toMatchObject({ costPrice: 1.2346, salePrice: 0 });

    await ws.tools.invoke('wms.sku.update', { skuCode: 'A-1', salePrice: 2.5, costPrice: null });
    const cleared = ws.skus.byCode('A-1')!;
    expect(cleared.salePrice).toBe(2.5);
    expect(cleared.costPrice).toBeUndefined();

    ws.replay();
    expect(ws.skus.byCode('A-1')).toMatchObject({ salePrice: 2.5 });
    expect(ws.skus.byCode('A-1')!.costPrice).toBeUndefined();
  });

  it('负数和超上限的价格被拒绝', async () => {
    await expect(
      ws.tools.invoke('wms.sku.create', { skuCode: 'A-1', name: '螺丝', costPrice: -1 }),
    ).rejects.toThrow(/不能小于 0|成本价/);
    await expect(
      ws.tools.invoke('wms.sku.create', { skuCode: 'A-1', name: '螺丝', salePrice: 1_000_000_001 }),
    ).rejects.toThrow(/不能大于|售价/);
    await ws.tools.invoke('wms.sku.create', { skuCode: 'A-1', name: '螺丝' });
    await expect(
      ws.tools.invoke('wms.order.create', {
        direction: 'in',
        lines: [{ skuCode: 'A-1', quantity: 1, unitPrice: -1 }],
      }),
    ).rejects.toThrow(PriceInvalidError);
    expect(ws.orders.list()).toHaveLength(0);
  });

  it('模块关掉后拒绝再写价格，档案上的价格还在，新单不带价', async () => {
    await ws.tools.invoke('wms.sku.create', { skuCode: 'A-1', name: '螺丝', costPrice: 3, salePrice: 8 });
    disablePrice();
    await expect(
      ws.tools.invoke('wms.sku.update', { skuCode: 'A-1', costPrice: 4 }),
    ).rejects.toThrow(PriceDisabledError);
    expect(ws.skus.byCode('A-1')!.costPrice).toBe(3);

    const created = (await ws.tools.invoke('wms.order.create', {
      direction: 'in',
      lines: [{ skuCode: 'A-1', quantity: 2 }],
    })) as { orderNo: string };
    const line = ws.orders.lines(ws.orders.byNo(created.orderNo)!.id)[0]!;
    expect(line.unitPrice).toBeUndefined();

    await expect(
      ws.tools.invoke('wms.order.create', {
        direction: 'in',
        lines: [{ skuCode: 'A-1', quantity: 1, unitPrice: 3 }],
      }),
    ).rejects.toThrow(PriceDisabledError);
  });

  it('模块关掉后改数量，原来的单价还在', async () => {
    await ws.tools.invoke('wms.sku.create', { skuCode: 'A-1', name: '螺丝', costPrice: 3 });
    const created = (await ws.tools.invoke('wms.order.create', {
      direction: 'in',
      orderNo: 'IN-KEEP',
      lines: [{ skuCode: 'A-1', quantity: 2 }],
    })) as { orderNo: string };
    expect(ws.orders.lines(ws.orders.byNo(created.orderNo)!.id)[0]!.unitPrice).toBe(3);
    disablePrice();
    await ws.tools.invoke('wms.order.revise', {
      orderNo: 'IN-KEEP',
      lines: [{ skuCode: 'A-1', quantity: 5 }],
    });
    const line = ws.orders.lines(ws.orders.byNo('IN-KEEP')!.id)[0]!;
    expect(line.quantity).toBe(5);
    expect(line.unitPrice).toBe(3);
  });

  it('入库默认成本价，出库默认售价；行上的单价和明确的空价优先', async () => {
    await ws.tools.invoke('wms.sku.create', { skuCode: 'A-1', name: '螺丝', costPrice: 2.5, salePrice: 9 });
    await ws.tools.invoke('wms.inventory.adjust', { skuCode: 'A-1', delta: 10 });

    const inbound = (await ws.tools.invoke('wms.order.create', {
      direction: 'in',
      lines: [
        { skuCode: 'A-1', quantity: 2 },
        { skuCode: 'A-1', quantity: 1, batchNo: 'B-PRICE', unitPrice: 4 },
        { skuCode: 'A-1', quantity: 1, batchNo: 'B-NONE', unitPrice: null },
      ],
    })) as { orderNo: string };
    const inLines = ws.orders.lines(ws.orders.byNo(inbound.orderNo)!.id);
    expect(inLines.map((line) => line.unitPrice ?? null)).toEqual([2.5, 4, null]);

    const outbound = (await ws.tools.invoke('wms.order.create', {
      direction: 'out',
      lines: [{ skuCode: 'A-1', quantity: 1 }],
    })) as { orderNo: string };
    expect(ws.orders.lines(ws.orders.byNo(outbound.orderNo)!.id)[0]!.unitPrice).toBe(9);

    const view = withOrderLines(ws, ws.orders.byNo(inbound.orderNo)!);
    expect(view.lines[0]).toMatchObject({ unitPrice: 2.5, amount: 5 });
    expect(view.lines[2]!.amount).toBeUndefined();
  });

  it('按包装录入时单价仍按基本单位，金额用换算后的数量', async () => {
    await ws.tools.invoke('wms.sku.create', {
      skuCode: 'A-1',
      name: '可乐',
      unit: '瓶',
      packages: [{ unit: '箱', ratio: 24 }],
      salePrice: 1,
    });
    await ws.tools.invoke('wms.inventory.adjust', { skuCode: 'A-1', delta: 48 });
    const created = (await ws.tools.invoke('wms.order.create', {
      direction: 'out',
      lines: [{ skuCode: 'A-1', quantity: 2, unit: '箱' }],
    })) as { orderNo: string };
    const view = withOrderLines(ws, ws.orders.byNo(created.orderNo)!);
    expect(view.lines[0]).toMatchObject({ quantity: 48, unitPrice: 1, amount: 48 });
  });

  it('客退没写单价时沿用原单，不用成本价', async () => {
    await ws.tools.invoke('wms.sku.create', { skuCode: 'A-1', name: '螺丝', costPrice: 1, salePrice: 8 });
    await ws.tools.invoke('wms.inventory.adjust', { skuCode: 'A-1', delta: 10 });
    await ws.tools.invoke('wms.order.create', {
      direction: 'out',
      orderNo: 'OUT-1',
      lines: [{ skuCode: 'A-1', quantity: 4, unitPrice: 7 }],
    });
    allowDirectShip(ws);
    await ws.tools.invoke('wms.order.transition', { orderNo: 'OUT-1', to: 'shipped' });

    const returned = (await ws.tools.invoke('wms.order.create', {
      direction: 'in',
      returnOf: 'OUT-1',
      lines: [{ skuCode: 'A-1', quantity: 4 }],
    })) as { orderNo: string };
    expect(ws.orders.lines(ws.orders.byNo(returned.orderNo)!.id)[0]!.unitPrice).toBe(7);
  });

  it('先进先出拆行后每一行都留着同一个单价', async () => {
    await ws.tools.invoke('wms.sku.create', { skuCode: 'A-1', name: '螺丝', salePrice: 4 });
    await ws.tools.invoke('wms.inventory.adjust', { skuCode: 'A-1', delta: 10, batchNo: 'B1' });
    await ws.tools.invoke('wms.inventory.adjust', { skuCode: 'A-1', delta: 10, batchNo: 'B2' });
    setFifo();
    const created = (await ws.tools.invoke('wms.order.create', {
      direction: 'out',
      lines: [{ skuCode: 'A-1', quantity: 15 }],
    })) as { orderNo: string };
    const lines = ws.orders.lines(ws.orders.byNo(created.orderNo)!.id);
    expect(lines.map((line) => [line.batchNo, line.quantity, line.unitPrice])).toEqual([
      ['B1', 10, 4],
      ['B2', 5, 4],
    ]);
  });

  it('库存金额只出现在标了成本价的 SKU 合计上，分页和全量一致', async () => {
    await ws.tools.invoke('wms.sku.create', { skuCode: 'A-1', name: '螺丝', costPrice: 2.5 });
    await ws.tools.invoke('wms.sku.create', { skuCode: 'B-2', name: '螺母' });
    await ws.tools.invoke('wms.inventory.adjust', { skuCode: 'A-1', delta: 10 });
    await ws.tools.invoke('wms.inventory.adjust', { skuCode: 'B-2', delta: 3 });

    const full = listInventorySummary(ws);
    const paged = listInventorySummaryPage(ws, { limit: 10, offset: 0 });
    expect(paged.rows).toEqual(full);
    const priced = full.find((row) => row.skuCode === 'A-1')!;
    const plain = full.find((row) => row.skuCode === 'B-2')!;
    expect(priced).toMatchObject({ costPrice: 2.5, stockValue: 25 });
    expect(plain.costPrice).toBeUndefined();
    expect(plain.stockValue).toBeUndefined();
  });

  it('出站快照带上已标的价格，没标的不出现', async () => {
    await ws.tools.invoke('wms.sku.create', { skuCode: 'A-1', name: '螺丝', costPrice: 2.5, salePrice: 0 });
    await ws.tools.invoke('wms.sku.create', { skuCode: 'B-2', name: '无价' });
    await ws.tools.invoke('wms.order.create', {
      direction: 'in',
      orderNo: 'IN-1',
      lines: [
        { skuCode: 'A-1', quantity: 4, unitPrice: 3 },
        { skuCode: 'B-2', quantity: 1 },
      ],
    });
    const queue = new IntegrationQueue(core.exposeDb(), 'ws-price');
    const orderSnap = buildOutboundSnapshot(ws, snapshotEvent('wms.order.created', { orderNo: 'IN-1' }), 'c1', queue);
    expect(orderSnap.ok).toBe(true);
    if (orderSnap.ok) {
      const lines = orderSnap.value.lines as Array<Record<string, unknown>>;
      expect(lines.map((line) => line.skuCode)).toEqual(['A-1', 'B-2']);
      expect(lines[0]).toMatchObject({ quantity: 4, unitPrice: 3, amount: 12 });
      expect(lines[1]?.unitPrice).toBeUndefined();
      expect(lines[1]?.amount).toBeUndefined();
    }
    const priced = buildOutboundSnapshot(ws, snapshotEvent('wms.sku.created', { skuCode: 'A-1' }), 'c1', queue);
    const plain = buildOutboundSnapshot(ws, snapshotEvent('wms.sku.created', { skuCode: 'B-2' }), 'c1', queue);
    expect(priced.ok && priced.value).toMatchObject({ skuCode: 'A-1', costPrice: 2.5, salePrice: 0 });
    if (plain.ok) {
      expect(plain.value.costPrice).toBeUndefined();
      expect(plain.value.salePrice).toBeUndefined();
    }
  });
});

function snapshotEvent(type: string, payload: Record<string, unknown>): EventEnvelope {
  return {
    eventId: '00000000-0000-4000-8000-000000000001',
    workspaceId: 'ws-price',
    actor: 'user:tester',
    lamport: 1,
    seq: 1,
    type,
    payload,
    createdAt: '2026-11-29T00:00:00.000Z',
  };
}

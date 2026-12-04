import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { OneCore, type PatchOp } from '@one/core';
import { PutawayDirectedError, PutawayNoSlotError, WmsDomain } from '../src/index.js';

/**
 * 定向上架是 module.putaway 的设置，默认关。
 * 打开后按规则顺序给每个源桶一个库位。手填不一致会被拒绝。
 */

let core: OneCore;
let ws: ReturnType<WmsDomain['workspace']>;

beforeEach(async () => {
  core = OneCore.open(':memory:');
  ws = WmsDomain.attach(core).workspace('ws-directed');
  await ws.tools.invoke('wms.sku.create', { skuCode: 'A-1', name: '螺丝' });
  await ws.tools.invoke('wms.location.create', { locationCode: 'A-01', name: '甲' });
  await ws.tools.invoke('wms.location.create', { locationCode: 'B-01', name: '乙' });
});

afterEach(() => {
  core.close();
});

function patch(ops: PatchOp[]): void {
  const { proposalId } = ws.profile.propose('user:tester', ops, '定向上架测试');
  ws.profile.confirm(proposalId, 'user:tester');
}

function setRules(settings: Record<string, unknown>): void {
  patch(
    Object.entries(settings).map(([key, value]) => ({
      op: 'replace' as const,
      path: `/modules/module.putaway/settings/${key}`,
      value,
    })),
  );
}

async function received(qty = 10): Promise<string> {
  const created = (await ws.tools.invoke('wms.order.create', {
    direction: 'in',
    lines: [{ skuCode: 'A-1', quantity: qty }],
  })) as { orderNo: string };
  await ws.tools.invoke('wms.order.transition', { orderNo: created.orderNo, to: 'received' });
  return created.orderNo;
}

function at(code: string): number {
  const skuId = ws.skus.byCode('A-1')!.id;
  const locationId = code === 'DEFAULT' ? 'DEFAULT' : ws.locations.byCode(code)!.id;
  return ws.inventory.quantityOf(skuId, locationId);
}

describe('定向上架', () => {
  it('默认关着：不带目标只确认，库存留在收货库位', async () => {
    expect(ws.profile.getSnapshot().modules['module.putaway']?.settings?.directed).toBe(false);
    const orderNo = await received();
    const result = (await ws.tools.invoke('wms.order.putaway', { orderNo })) as { suggestions?: unknown };
    expect(result.suggestions).toBeUndefined();
    expect(at('DEFAULT')).toBe(10);
    expect(ws.orders.byNo(orderNo)?.state).toBe('putaway');
  });

  it('打开后不带目标就上到规则给出的空库位', async () => {
    setRules({ directed: true });
    const orderNo = await received();
    const plan = (await ws.tools.invoke('wms.putaway.plan', { orderNo })) as {
      directed: boolean;
      suggestions: { toLocationCode: string; rule: string }[];
    };
    expect(plan.directed).toBe(true);
    expect(plan.suggestions[0]).toMatchObject({ toLocationCode: 'A-01', rule: 'empty' });
    const done = (await ws.tools.invoke('wms.order.putaway', { orderNo })) as {
      suggestions: { toLocationCode: string }[];
      movedLines: { toLocationCode: string; quantity: number }[];
    };
    expect(done.suggestions[0]?.toLocationCode).toBe('A-01');
    expect(done.movedLines).toEqual([
      expect.objectContaining({ toLocationCode: 'A-01', quantity: 10 }),
    ]);
    expect(at('DEFAULT')).toBe(0);
    expect(at('A-01')).toBe(10);
  });

  it('手填的库位必须和系统建议一致', async () => {
    setRules({ directed: true });
    const orderNo = await received();
    await expect(
      ws.tools.invoke('wms.order.putaway', {
        orderNo,
        targets: [{ skuCode: 'A-1', toLocationCode: 'B-01' }],
      }),
    ).rejects.toBeInstanceOf(PutawayDirectedError);
    expect(ws.orders.byNo(orderNo)?.state).toBe('received');
    expect(at('DEFAULT')).toBe(10);
  });

  it('固定库位优先，其次合并同一货主已有的货，最后才是空库位', async () => {
    await ws.tools.invoke('wms.sku.update', { skuCode: 'A-1', putawayLocationCode: 'B-01' });
    setRules({ directed: true });
    const fixed = await received(4);
    await ws.tools.invoke('wms.order.putaway', { orderNo: fixed });
    expect(at('B-01')).toBe(4);

    await ws.tools.invoke('wms.sku.update', { skuCode: 'A-1', putawayLocationCode: '' });
    setRules({ fixedEnabled: false });
    const merged = await received(3);
    await ws.tools.invoke('wms.order.putaway', { orderNo: merged });
    expect(at('B-01')).toBe(7);
    expect(at('A-01')).toBe(0);
  });

  it('空库位可以限定库区；容量不够的库位跳过；没有库位就拒绝', async () => {
    await ws.tools.invoke('wms.zone.create', { zoneCode: 'STOR', name: '存货', kind: 'storage' });
    await ws.tools.invoke('wms.zone.create', { zoneCode: 'SHIP', name: '发货', kind: 'shipping' });
    await ws.tools.invoke('wms.location.update', { locationCode: 'A-01', zoneCode: 'SHIP' });
    await ws.tools.invoke('wms.location.update', { locationCode: 'B-01', zoneCode: 'STOR', capacity: 2 });
    await ws.tools.invoke('wms.location.create', { locationCode: 'C-01', name: '丙', zoneCode: 'STOR', capacity: 20 });
    setRules({ directed: true, fixedEnabled: false, consolidateEnabled: false, emptyZoneCodes: 'STOR' });
    const orderNo = await received(5);
    await ws.tools.invoke('wms.order.putaway', { orderNo });
    expect(at('C-01')).toBe(5);
    expect(at('B-01')).toBe(0);

    setRules({ emptyEnabled: false, fallbackEnabled: false });
    const stuck = await received(1);
    await expect(ws.tools.invoke('wms.order.putaway', { orderNo: stuck })).rejects.toBeInstanceOf(PutawayNoSlotError);
  });

  it('前面的规则都没命中时用兜底库位', async () => {
    setRules({
      directed: true,
      fixedEnabled: false,
      consolidateEnabled: false,
      emptyEnabled: false,
      fallbackEnabled: true,
      fallbackLocationCode: 'B-01',
    });
    const orderNo = await received(2);
    await ws.tools.invoke('wms.order.putaway', { orderNo });
    expect(at('B-01')).toBe(2);
  });
});

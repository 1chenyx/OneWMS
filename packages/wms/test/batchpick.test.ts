import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { OneCore } from '@one/core';
import {
  BatchDisabledError,
  BatchExistsError,
  BatchNoOrdersError,
  BatchOrderStateError,
  BatchOrderTakenError,
  BatchPickError,
  BatchRequiredError,
  BatchTooManyError,
  BatchWaveConflictError,
  InsufficientStockError,
  OrderNotFoundError,
  WmsDomain,
  getBatch,
} from '../src/index.js';

/**
 * 分播把多张已创建或已释放的出库单按勾选顺序分到格口。
 * 组批不动库存。开始分播生成一张拣货单。和波次不能占用同一张单。
 */

let core: OneCore;
let ws: ReturnType<WmsDomain['workspace']>;

beforeEach(async () => {
  core = OneCore.open(':memory:');
  ws = WmsDomain.attach(core).workspace('ws-batch');
  setModule('module.qc', false);
  setModule('module.release', false);
  setModule('module.batchpick', true);
  await ws.tools.invoke('wms.sku.create', { skuCode: 'A-1', name: '螺丝' });
  await ws.tools.invoke('wms.sku.create', { skuCode: 'B-2', name: '螺母' });
  await ws.tools.invoke('wms.location.create', { locationCode: 'A-01', name: '一号架' });
  await ws.tools.invoke('wms.location.create', { locationCode: 'B-02', name: '二号架' });
});

afterEach(() => {
  core.close();
});

function setModule(id: string, enabled: boolean): void {
  const { proposalId } = ws.profile.propose(
    'user:tester',
    [{ op: 'replace', path: `/modules/${id}/enabled`, value: enabled }],
    '测试开关',
  );
  ws.profile.confirm(proposalId, 'user:tester');
}

function countEvents(): number {
  let n = 0;
  ws.events.forEach(() => n++);
  return n;
}

async function stock(skuCode: string, qty: number, locationCode: string): Promise<void> {
  const created = (await ws.tools.invoke('wms.order.create', {
    direction: 'in',
    lines: [{ skuCode, quantity: qty, locationCode }],
  })) as { orderNo: string };
  await ws.tools.invoke('wms.order.transition', { orderNo: created.orderNo, to: 'received' });
  await ws.tools.invoke('wms.order.putaway', { orderNo: created.orderNo });
  await ws.tools.invoke('wms.order.transition', { orderNo: created.orderNo, to: 'done' });
}

async function outbound(skuCode: string, qty: number, locationCode: string): Promise<string> {
  const created = (await ws.tools.invoke('wms.order.create', {
    direction: 'out',
    lines: [{ skuCode, quantity: qty, locationCode }],
  })) as { orderNo: string };
  return created.orderNo;
}

describe('组成分播', () => {
  it('按勾选顺序分格口，单据进入已分播，库存不动', async () => {
    await stock('A-1', 20, 'A-01');
    await stock('B-2', 10, 'B-02');
    const first = await outbound('A-1', 4, 'A-01');
    const second = await outbound('A-1', 6, 'A-01');
    const third = await outbound('B-2', 2, 'B-02');
    await expect(ws.tools.invoke('wms.order.transition', { orderNo: first, to: 'batched' })).rejects.toBeInstanceOf(
      BatchRequiredError,
    );

    const created = (await ws.tools.invoke('wms.batch.create', { orderNos: [second, first, third] })) as {
      batchNo: string;
      bins: { binNo: number; orderNo: string }[];
    };
    expect(created.batchNo).toMatch(/^SD-/);
    expect(created.bins).toEqual([
      { binNo: 1, orderNo: second },
      { binNo: 2, orderNo: first },
      { binNo: 3, orderNo: third },
    ]);
    expect(ws.orders.byNo(first)!.state).toBe('batched');
    expect(ws.inventory.totalOf(ws.skus.byCode('A-1')!.id)).toBe(20);

    const batch = getBatch(ws, created.batchNo)!;
    expect(batch.walk.map((line) => [line.locationCode, line.skuCode, line.quantity])).toEqual([
      ['A-01', 'A-1', 10],
      ['B-02', 'B-2', 2],
    ]);
    expect(batch.walk[0]!.orders.map((part) => [part.binNo, part.orderNo])).toEqual([
      [1, second],
      [2, first],
    ]);
  });

  it('取消分播后出库单回到已创建，可以重新分', async () => {
    await stock('A-1', 20, 'A-01');
    const first = await outbound('A-1', 2, 'A-01');
    const second = await outbound('A-1', 3, 'A-01');
    const created = (await ws.tools.invoke('wms.batch.create', { orderNos: [first, second] })) as { batchNo: string };
    await ws.tools.invoke('wms.batch.cancel', { batchNo: created.batchNo });
    expect(ws.batches.byNo(created.batchNo)!.state).toBe('canceled');
    expect(ws.orders.byNo(first)!.state).toBe('created');
    const again = (await ws.tools.invoke('wms.batch.create', { orderNos: [first] })) as { batchNo: string };
    expect(again.batchNo).not.toBe(created.batchNo);
    expect(ws.orders.byNo(first)!.state).toBe('batched');
    expect(ws.batches.orders(ws.batches.byNo(again.batchNo)!.id)[0]!.binNo).toBe(1);
  });

  it('已经在波次里的单不能分播，已经分播的单不能再组波', async () => {
    await stock('A-1', 20, 'A-01');
    const waved = await outbound('A-1', 2, 'A-01');
    const free = await outbound('A-1', 2, 'A-01');
    const wave = (await ws.tools.invoke('wms.wave.create', { orderNos: [waved] })) as { waveNo: string };
    await expect(ws.tools.invoke('wms.batch.create', { orderNos: [waved, free] })).rejects.toBeInstanceOf(
      BatchWaveConflictError,
    );
    expect(ws.orders.byNo(free)!.state).toBe('created');

    const seeded = await outbound('A-1', 1, 'A-01');
    await ws.tools.invoke('wms.batch.create', { orderNos: [seeded] });
    await expect(ws.tools.invoke('wms.wave.create', { orderNos: [seeded] })).rejects.toBeInstanceOf(BatchOrderTakenError);
    expect(ws.waves.byNo(wave.waveNo)!.state).toBe('open');
  });

  it('超过格口上限整批不动', async () => {
    await stock('A-1', 30, 'A-01');
    const { proposalId } = ws.profile.propose(
      'user:tester',
      [{ op: 'replace', path: '/modules/module.batchpick/settings/maxOrders', value: 2 }],
      '格口收紧',
    );
    ws.profile.confirm(proposalId, 'user:tester');
    const orders = [await outbound('A-1', 1, 'A-01'), await outbound('A-1', 1, 'A-01'), await outbound('A-1', 1, 'A-01')];
    const before = countEvents();
    await expect(ws.tools.invoke('wms.batch.create', { orderNos: orders })).rejects.toBeInstanceOf(BatchTooManyError);
    expect(countEvents()).toBe(before);
    expect(ws.orders.byNo(orders[0]!)!.state).toBe('created');
  });

  it('分播关掉后不能再开新批次', async () => {
    await stock('A-1', 10, 'A-01');
    const orderNo = await outbound('A-1', 1, 'A-01');
    setModule('module.batchpick', false);
    await expect(ws.tools.invoke('wms.batch.create', { orderNos: [orderNo] })).rejects.toBeInstanceOf(BatchDisabledError);
  });

  it('空单、入库单、重复单号和找不到的单都不能分', async () => {
    await stock('A-1', 10, 'A-01');
    await expect(ws.tools.invoke('wms.batch.create', { orderNos: [] })).rejects.toBeInstanceOf(BatchNoOrdersError);
    const inbound = (await ws.tools.invoke('wms.order.create', {
      direction: 'in',
      lines: [{ skuCode: 'A-1', quantity: 1, locationCode: 'A-01' }],
    })) as { orderNo: string };
    await expect(ws.tools.invoke('wms.batch.create', { orderNos: [inbound.orderNo] })).rejects.toBeInstanceOf(
      BatchOrderStateError,
    );
    await expect(ws.tools.invoke('wms.batch.create', { orderNos: ['NO-SUCH'] })).rejects.toBeInstanceOf(OrderNotFoundError);
    const first = await outbound('A-1', 1, 'A-01');
    await ws.tools.invoke('wms.batch.create', { batchNo: 'SD-FIXED', orderNos: [first] });
    const second = await outbound('A-1', 1, 'A-01');
    const before = countEvents();
    await expect(ws.tools.invoke('wms.batch.create', { batchNo: 'SD-FIXED', orderNos: [second] })).rejects.toBeInstanceOf(
      BatchExistsError,
    );
    expect(countEvents()).toBe(before);
    expect(ws.orders.byNo(second)!.state).toBe('created');
  });

  it('释放开着时，已创建的出库单要先释放', async () => {
    await stock('A-1', 10, 'A-01');
    setModule('module.release', true);
    const created = (await ws.tools.invoke('wms.order.create', {
      direction: 'out',
      lines: [{ skuCode: 'A-1', quantity: 1, locationCode: 'A-01' }],
    })) as { orderNo: string; state: string };
    expect(created.state).toBe('pending_release');
    await expect(ws.tools.invoke('wms.batch.create', { orderNos: [created.orderNo] })).rejects.toBeInstanceOf(
      BatchOrderStateError,
    );
    await ws.tools.invoke('wms.release.run', { orderNo: created.orderNo });
    expect(ws.orders.byNo(created.orderNo)!.state).toBe('released');
    await expect(ws.tools.invoke('wms.batch.create', { orderNos: [created.orderNo] })).resolves.toMatchObject({
      state: 'open',
    });
    expect(ws.orders.byNo(created.orderNo)!.state).toBe('batched');
  });
});

describe('开始分播', () => {
  it('整批生成一张拣货单，两张单都进入拣货中，不能单独拣', async () => {
    await stock('A-1', 20, 'A-01');
    const first = await outbound('A-1', 4, 'A-01');
    const second = await outbound('A-1', 5, 'A-01');
    const created = (await ws.tools.invoke('wms.batch.create', { orderNos: [first, second] })) as { batchNo: string };
    await expect(ws.tools.invoke('wms.order.transition', { orderNo: first, to: 'picking' })).rejects.toBeInstanceOf(
      BatchPickError,
    );
    const released = (await ws.tools.invoke('wms.batch.pick', { batchNo: created.batchNo })) as { pickingNo: string };
    expect(ws.orders.byNo(first)!.state).toBe('picking');
    expect(ws.orders.byNo(second)!.state).toBe('picking');
    expect(ws.batches.byNo(created.batchNo)!.state).toBe('picking');
    expect(ws.batches.byNo(created.batchNo)!.pickingNo).toBe(released.pickingNo);
    const lines = ws.pickings.lines(ws.pickings.byNo(released.pickingNo)!.id);
    expect(lines.map((line) => line.orderNo).sort()).toEqual([first, second].sort());
    expect(ws.inventory.listReservations(ws.orders.byNo(first)!.id).reduce((sum, row) => sum + row.quantity, 0)).toBe(4);
    expect(ws.inventory.totalOf(ws.skus.byCode('A-1')!.id)).toBe(20);
  });

  it('加起来超过库存时整批留在已分播', async () => {
    await stock('A-1', 10, 'A-01');
    const first = await outbound('A-1', 6, 'A-01');
    const second = await outbound('A-1', 6, 'A-01');
    const created = (await ws.tools.invoke('wms.batch.create', { orderNos: [first, second] })) as { batchNo: string };
    const before = countEvents();
    await expect(ws.tools.invoke('wms.batch.pick', { batchNo: created.batchNo })).rejects.toBeInstanceOf(
      InsufficientStockError,
    );
    expect(countEvents()).toBe(before);
    expect(ws.orders.byNo(first)!.state).toBe('batched');
    expect(ws.batches.byNo(created.batchNo)!.state).toBe('open');
    expect(ws.pickings.list()).toHaveLength(0);
  });

  it('释放开着时取消回到已释放', async () => {
    await stock('A-1', 10, 'A-01');
    const orderNo = await outbound('A-1', 1, 'A-01');
    const created = (await ws.tools.invoke('wms.batch.create', { orderNos: [orderNo] })) as { batchNo: string };
    setModule('module.release', true);
    await ws.tools.invoke('wms.batch.cancel', { batchNo: created.batchNo });
    expect(ws.orders.byNo(orderNo)!.state).toBe('released');
  });
});

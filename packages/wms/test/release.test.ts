import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { OneCore, type PatchOp } from '@one/core';
import {
  DEFAULT_LOCATION_ID,
  OrderNotFoundError,
  ReleaseDisabledError,
  ReleaseOrderError,
  ReleasePartialError,
  ReleaseRequiredError,
  ReleaseRunRequiredError,
  ReleaseShortError,
  ReleaseStateError,
  WmsDomain,
} from '../src/index.js';
import { outboundReleasePatch } from '../src/release-manifest.js';
import { releaseFlowGates } from './direct-ship.js';

/**
 * module.release：出库可承诺量闸门。
 * 建单后进入待释放。放行不占库存、不扣库存。不够的整单留下。
 * 本文件不关释放。质检、波次、复核、打包、装车由测试装置关掉，拣货仍开着。
 */

let core: OneCore;
let ws: ReturnType<WmsDomain['workspace']>;

beforeEach(async () => {
  core = OneCore.open(':memory:');
  ws = WmsDomain.attach(core).workspace('ws-release');
  releaseFlowGates(ws);
  await ws.tools.invoke('wms.sku.create', { skuCode: 'A-1', name: '螺丝' });
});

afterEach(() => {
  core.close();
});

function patch(ops: PatchOp[], note: string): void {
  const { proposalId } = ws.profile.propose('user:tester', ops, note);
  ws.profile.confirm(proposalId, 'user:tester');
}

function onHand(): number {
  return ws.inventory.quantityOf(ws.skus.byCode('A-1')!.id, DEFAULT_LOCATION_ID);
}

async function stock(qty: number, locationCode?: string): Promise<void> {
  await ws.tools.invoke('wms.inventory.adjust', {
    skuCode: 'A-1',
    delta: qty,
    reason: '期初',
    ...(locationCode ? { locationCode } : {}),
  });
}

async function outbound(orderNo: string, qty: number, priority?: number, locationCode?: string): Promise<void> {
  await ws.tools.invoke('wms.order.create', {
    direction: 'out',
    orderNo,
    ...(priority !== undefined ? { priority } : {}),
    lines: [{ skuCode: 'A-1', quantity: qty, ...(locationCode ? { locationCode } : {}) }],
  });
}

describe('module.release', () => {
  it('出库建单进入待释放，库存和占用都不变；入库仍是已创建', async () => {
    await stock(10);
    const created = (await outboundReturn('OUT-1', 4)) as { state: string };
    expect(created.state).toBe('pending_release');
    expect(ws.orders.byNo('OUT-1')).toMatchObject({ state: 'pending_release', priority: 5 });
    expect(onHand()).toBe(10);
    expect(ws.inventory.listReservations(ws.orders.byNo('OUT-1')!.id)).toHaveLength(0);

    await ws.tools.invoke('wms.order.create', {
      direction: 'in',
      orderNo: 'IN-1',
      priority: 1,
      lines: [{ skuCode: 'A-1', quantity: 1 }],
    });
    expect(ws.orders.byNo('IN-1')?.state).toBe('created');
    expect(ws.orders.byNo('IN-1')).not.toHaveProperty('priority');
    await expect(ws.tools.invoke('wms.release.run', { orderNo: 'IN-1' })).rejects.toBeInstanceOf(ReleaseOrderError);
    await expect(ws.tools.invoke('wms.release.run', { orderNo: 'NO-SUCH' })).rejects.toBeInstanceOf(OrderNotFoundError);
  });

  it('两张都够建单的出库单，只放得下先放的那张；点名不够的拒绝且不改状态', async () => {
    await stock(10);
    await outbound('HI', 8, 1);
    await outbound('LO', 8, 9);
    expect(ws.orders.byNo('HI')?.state).toBe('pending_release');
    expect(ws.orders.byNo('LO')?.state).toBe('pending_release');

    const preview = (await ws.tools.invoke('wms.release.check', {})) as {
      orders: { orderNo: string; ok: boolean; priority: number }[];
    };
    expect(preview.orders.map((row) => row.orderNo)).toEqual(['HI', 'LO']);
    expect(preview.orders[0]).toMatchObject({ ok: true, priority: 1 });
    expect(preview.orders[1]?.ok).toBe(false);
    expect(onHand()).toBe(10);

    const ran = (await ws.tools.invoke('wms.release.run', { orderNo: 'HI' })) as { released: string[]; flushed: boolean };
    expect(ran).toMatchObject({ released: ['HI'], flushed: false });
    expect(ws.orders.byNo('HI')?.state).toBe('released');
    expect(onHand()).toBe(10);
    expect(ws.inventory.listReservations(ws.orders.byNo('HI')!.id)).toHaveLength(0);

    await expect(ws.tools.invoke('wms.release.run', { orderNo: 'LO' })).rejects.toThrow('可承诺量不够：A-1 还差 6');
    expect(ws.orders.byNo('LO')?.state).toBe('pending_release');
    await expect(ws.tools.invoke('wms.release.run', { orderNo: 'HI' })).rejects.toBeInstanceOf(ReleaseStateError);
  });

  it('待释放不能跳去拣货，也不能用流转直接改成已释放；取消可以', async () => {
    await stock(4);
    await outbound('OUT-1', 2);
    await expect(ws.tools.invoke('wms.order.transition', { orderNo: 'OUT-1', to: 'picking' })).rejects.toBeInstanceOf(
      ReleaseRequiredError,
    );
    await expect(ws.tools.invoke('wms.order.transition', { orderNo: 'OUT-1', to: 'released' })).rejects.toBeInstanceOf(
      ReleaseRunRequiredError,
    );
    expect(ws.orders.byNo('OUT-1')?.state).toBe('pending_release');

    await ws.tools.invoke('wms.order.cancel', { orderNo: 'OUT-1' });
    expect(ws.orders.byNo('OUT-1')?.state).toBe('canceled');

    patch([{ op: 'replace', path: '/modules/module.release/enabled', value: false }], '先关掉释放');
    await outbound('OLD', 1);
    expect(ws.orders.byNo('OLD')?.state).toBe('created');
    patch([{ op: 'replace', path: '/modules/module.release/enabled', value: true }], '再打开释放');
    await expect(ws.tools.invoke('wms.order.transition', { orderNo: 'OLD', to: 'picking' })).rejects.toBeInstanceOf(
      ReleaseRequiredError,
    );
    expect(ws.orders.byNo('OLD')?.state).toBe('created');
  });

  it('放行之后，波次关着可以直接拣货并占用，库存仍不扣', async () => {
    await stock(10);
    await outbound('OUT-1', 4);
    await ws.tools.invoke('wms.release.run', { orderNo: 'OUT-1' });
    await ws.tools.invoke('wms.order.transition', { orderNo: 'OUT-1', to: 'picking' });
    expect(ws.orders.byNo('OUT-1')?.state).toBe('picking');
    expect(ws.inventory.listReservations(ws.orders.byNo('OUT-1')!.id).reduce((sum, row) => sum + row.quantity, 0)).toBe(4);
    expect(onHand()).toBe(10);
  });

  it('批量时优先级小的先放', async () => {
    await stock(10);
    await outbound('LATE', 4, 9);
    await outbound('EARLY', 4, 1);
    const both = (await ws.tools.invoke('wms.release.run', {})) as { released: string[] };
    expect(both.released).toEqual(['EARLY', 'LATE']);
  });

  it('高优先级不够时跳过，后面更小的单仍可放行', async () => {
    await stock(10);
    await outbound('BIG', 8, 1);
    await outbound('SMALL', 3, 5);
    await ws.tools.invoke('wms.inventory.adjust', { skuCode: 'A-1', delta: -6, reason: '挪走' });
    const skipped = (await ws.tools.invoke('wms.release.run', {})) as {
      released: string[];
      skipped: { orderNo: string }[];
    };
    expect(skipped.released).toEqual(['SMALL']);
    expect(skipped.skipped.map((row) => row.orderNo)).toEqual(['BIG']);
    expect(ws.orders.byNo('BIG')?.state).toBe('pending_release');
    expect(ws.orders.byNo('SMALL')?.state).toBe('released');
  });

  it('排除库位上的货不进池子；行上点名该库位时只看那一桶', async () => {
    await ws.tools.invoke('wms.location.create', { locationCode: 'SHOW', name: '展示' });
    await stock(10);
    await stock(100, 'SHOW');
    patch(
      [{ op: 'replace', path: '/modules/module.release/settings/excludeLocations', value: ['SHOW', 'NO-SUCH'] }],
      '展示库位不参与可承诺量',
    );
    await outbound('POOL', 8);
    await outbound('POOL-2', 8);
    await ws.tools.invoke('wms.release.run', { orderNo: 'POOL' });
    await expect(ws.tools.invoke('wms.release.run', { orderNo: 'POOL-2' })).rejects.toBeInstanceOf(ReleaseShortError);
    expect(ws.orders.byNo('POOL-2')?.state).toBe('pending_release');

    await outbound('SHOW-1', 60, undefined, 'SHOW');
    await ws.tools.invoke('wms.release.run', { orderNo: 'SHOW-1' });
    expect(ws.orders.byNo('SHOW-1')?.state).toBe('released');
    await outbound('SHOW-2', 50, undefined, 'SHOW');
    await expect(ws.tools.invoke('wms.release.run', { orderNo: 'SHOW-2' })).rejects.toThrow('A-1（SHOW） 还差 10');
  });

  it('关掉之后新单停在已创建；执行释放把还在待释放的单直接放行，不看可用量', async () => {
    await stock(10);
    await outbound('PEND', 8);
    await ws.tools.invoke('wms.inventory.adjust', { skuCode: 'A-1', delta: -9, reason: '挪走' });
    patch([{ op: 'replace', path: '/modules/module.release/enabled', value: false }], '关掉订单释放');
    await outbound('FRESH', 1);
    expect(ws.orders.byNo('FRESH')).toMatchObject({ state: 'created' });
    expect(ws.orders.byNo('FRESH')).not.toHaveProperty('priority');

    const flushed = await ws.tools.invoke('wms.release.run', { orderNo: 'NOPE' });
    expect(flushed).toEqual({ released: ['PEND'], skipped: [], flushed: true });
    expect(ws.orders.byNo('PEND')?.state).toBe('released');
    expect(ws.orders.byNo('FRESH')?.state).toBe('created');
    await expect(ws.tools.invoke('wms.release.check', {})).rejects.toBeInstanceOf(ReleaseDisabledError);
  });

  it('部分释放开着时拒绝，队列空时什么都不放；优先级必须是 1 到 9', async () => {
    const empty = await ws.tools.invoke('wms.release.run', {});
    expect(empty).toEqual({ released: [], skipped: [], flushed: false });

    await stock(4);
    await outbound('OUT-1', 1);
    patch([{ op: 'replace', path: '/modules/module.release/settings/partialRelease', value: true }], '打开部分释放');
    await expect(ws.tools.invoke('wms.release.run', { orderNo: 'OUT-1' })).rejects.toBeInstanceOf(ReleasePartialError);
    expect(ws.orders.byNo('OUT-1')?.state).toBe('pending_release');

    await expect(
      ws.tools.invoke('wms.order.create', {
        direction: 'out',
        orderNo: 'BAD',
        priority: 0,
        lines: [{ skuCode: 'A-1', quantity: 1 }],
      }),
    ).rejects.toThrow('优先级');
    await expect(
      ws.tools.invoke('wms.order.create', {
        direction: 'out',
        orderNo: 'BAD',
        priority: 10,
        lines: [{ skuCode: 'A-1', quantity: 1 }],
      }),
    ).rejects.toThrow('优先级');
  });

  it('重放保留待释放和优先级；边上已经在时补丁是空操作', async () => {
    await stock(5);
    await outbound('OUT-R', 2, 3);
    ws.replay();
    expect(ws.orders.byNo('OUT-R')).toMatchObject({ state: 'pending_release', priority: 3 });
    await ws.tools.invoke('wms.release.run', { orderNo: 'OUT-R' });
    ws.replay();
    expect(ws.orders.byNo('OUT-R')).toMatchObject({ state: 'released', priority: 3 });
    expect(onHand()).toBe(5);

    const outboundFlow = ws.profile.getSnapshot().workflows.outbound;
    expect(outboundFlow).toBeTruthy();
    expect(outboundReleasePatch(outboundFlow!)).toBeNull();
    const stripped = {
      ...outboundFlow!,
      states: outboundFlow!.states.filter((state) => state.id !== 'pending_release' && state.id !== 'released'),
      transitions: outboundFlow!.transitions.filter(
        (edge) => edge.from !== 'pending_release' && edge.from !== 'released' && edge.to !== 'pending_release',
      ),
    };
    const ops = outboundReleasePatch(stripped);
    expect(ops?.filter((op) => op.op === 'add')).toHaveLength(2);
    expect(ops?.some((op) => op.op === 'replace' && op.path === '/workflows/outbound/transitions')).toBe(true);
  });

  it('波次重新打开后只收已释放的出库单', async () => {
    patch([{ op: 'replace', path: '/modules/module.wave/enabled', value: true }], '打开波次');
    await stock(10);
    await outbound('REL', 4);
    await ws.tools.invoke('wms.release.run', { orderNo: 'REL' });
    await ws.tools.invoke('wms.wave.create', { orderNos: ['REL'], waveNo: 'WV-1' });
    expect(ws.orders.byNo('REL')?.state).toBe('waved');
    expect(onHand()).toBe(10);

    patch([{ op: 'replace', path: '/modules/module.release/enabled', value: false }], '关掉订单释放');
    await outbound('OLD', 2);
    expect(ws.orders.byNo('OLD')?.state).toBe('created');
    patch([{ op: 'replace', path: '/modules/module.release/enabled', value: true }], '再打开订单释放');
    await expect(ws.tools.invoke('wms.wave.create', { orderNos: ['OLD'], waveNo: 'WV-2' })).rejects.toBeInstanceOf(
      ReleaseRequiredError,
    );
    expect(ws.orders.byNo('OLD')?.state).toBe('created');
  });
});

async function outboundReturn(orderNo: string, qty: number): Promise<unknown> {
  return ws.tools.invoke('wms.order.create', {
    direction: 'out',
    orderNo,
    lines: [{ skuCode: 'A-1', quantity: qty }],
  });
}

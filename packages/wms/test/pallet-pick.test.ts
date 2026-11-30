import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { OneCore, type PatchOp } from '@one/core';
import {
  DEFAULT_BATCH_NO,
  LpnPackedError,
  LpnPickError,
  WmsDomain,
  listPickingsWithLines,
  lpnStock,
} from '../src/index.js';
import { allowDirectShip } from './direct-ship.js';

/**
 * 按托拣货：整托可以承诺、建议、确认。关单或直接发货时把托上的货出掉。
 * 凑不满一整托的数量仍然要先卸下。
 */

let core: OneCore;
let ws: ReturnType<WmsDomain['workspace']>;

beforeEach(async () => {
  core = OneCore.open(':memory:');
  ws = WmsDomain.attach(core).workspace('ws-pallet-pick');
  await ws.tools.invoke('wms.sku.create', { skuCode: 'A-1', name: '螺丝' });
  await ws.tools.invoke('wms.location.create', { locationCode: 'A-01', name: '一号架' });
  await ws.tools.invoke('wms.location.create', { locationCode: 'B-02', name: '二号架' });
});

afterEach(() => {
  core.close();
});

function locationId(code: string): string {
  return ws.locations.byCode(code)!.id;
}

function qty(skuCode: string, locationCode: string, batchNo = DEFAULT_BATCH_NO): number {
  return ws.inventory.quantityOf(ws.skus.byCode(skuCode)!.id, locationId(locationCode), batchNo);
}

async function put(skuCode: string, locationCode: string, quantity: number, batchNo?: string): Promise<void> {
  await ws.tools.invoke('wms.inventory.adjust', {
    skuCode,
    delta: quantity,
    locationCode,
    ...(batchNo ? { batchNo } : {}),
    reason: '期初',
  });
}

async function pack(lpnCode: string, locationCode: string, skuCode: string, quantity: number, batchNo?: string): Promise<void> {
  await ws.tools.invoke('wms.lpn.create', { lpnCode, locationCode });
  await ws.tools.invoke('wms.lpn.pack', {
    lpnCode,
    skuCode,
    quantity,
    ...(batchNo ? { batchNo } : {}),
  });
}

async function orderOut(orderNo: string, quantity: number, locationCode = 'A-01', skuCode = 'A-1', extra?: Record<string, unknown>): Promise<void> {
  await ws.tools.invoke('wms.order.create', {
    direction: 'out',
    orderNo,
    lines: [{ skuCode, quantity, locationCode, ...extra }],
  });
}

describe('按托拣货', () => {
  it('整托建议、确认、关单后库存和托盘行都清掉', async () => {
    await put('A-1', 'A-01', 10);
    await pack('P-1', 'A-01', 'A-1', 10);
    await orderOut('OUT-1', 10);
    await ws.tools.invoke('wms.order.transition', { orderNo: 'OUT-1', to: 'picking' });
    const created = (await ws.tools.invoke('wms.picking.create', { orderNos: ['OUT-1'] })) as { pickingNo: string };
    const suggested = listPickingsWithLines(ws)[0]!.lines[0]!;
    expect(suggested.suggestedLpns).toEqual([{ lpnId: ws.lpns.byCode('P-1')!.id, lpnCode: 'P-1', quantity: 10 }]);

    const picked = (await ws.tools.invoke('wms.picking.pick', {
      pickingNo: created.pickingNo,
      orderNo: 'OUT-1',
      skuCode: 'A-1',
      pickedQty: 10,
    })) as { lpnCodes: string[] };
    expect(picked.lpnCodes).toEqual(['P-1']);
    expect(listPickingsWithLines(ws)[0]!.lines[0]!.lpns).toEqual([
      { lpnCode: 'P-1', batchNo: 'DEFAULT', quantity: 10 },
    ]);

    await ws.tools.invoke('wms.picking.close', { pickingNo: created.pickingNo });
    expect(qty('A-1', 'A-01')).toBe(0);
    expect(lpnStock(ws, 'P-1').lines).toEqual([]);
    expect(ws.orders.byNo('OUT-1')?.state).toBe('picked');

    ws.replay();
    expect(qty('A-1', 'A-01')).toBe(0);
    expect(lpnStock(ws, 'P-1').lines).toEqual([]);
    expect(listPickingsWithLines(ws)[0]!.lines[0]!.lpns).toEqual([
      { lpnCode: 'P-1', batchNo: 'DEFAULT', quantity: 10 },
    ]);
  });

  it('点名另一托，不拿件数相同的前一托', async () => {
    await put('A-1', 'A-01', 20);
    await pack('P-1', 'A-01', 'A-1', 10);
    await pack('P-2', 'A-01', 'A-1', 10);
    await orderOut('OUT-1', 10);
    await ws.tools.invoke('wms.order.transition', { orderNo: 'OUT-1', to: 'picking' });
    const created = (await ws.tools.invoke('wms.picking.create', { orderNos: ['OUT-1'] })) as { pickingNo: string };
    expect(listPickingsWithLines(ws)[0]!.lines[0]!.suggestedLpns.map((row) => row.lpnCode)).toEqual(['P-1']);

    await ws.tools.invoke('wms.picking.pick', {
      pickingNo: created.pickingNo,
      orderNo: 'OUT-1',
      skuCode: 'A-1',
      pickedQty: 10,
      lpnCodes: ['P-2'],
    });
    await ws.tools.invoke('wms.picking.close', { pickingNo: created.pickingNo });
    expect(qty('A-1', 'A-01')).toBe(10);
    expect(lpnStock(ws, 'P-1').lines).toEqual([{ skuCode: 'A-1', batchNo: 'DEFAULT', quantity: 10 }]);
    expect(lpnStock(ws, 'P-2').lines).toEqual([]);
  });

  it('凑不满一整托的数量拒绝，两托刚好凑满可以出', async () => {
    await put('A-1', 'A-01', 16);
    await pack('P-6', 'A-01', 'A-1', 6);
    await pack('P-10', 'A-01', 'A-1', 10);
    await expect(orderOut('OUT-SHORT', 4)).rejects.toThrow(LpnPackedError);

    await orderOut('OUT-1', 16);
    await ws.tools.invoke('wms.order.transition', { orderNo: 'OUT-1', to: 'picking' });
    const created = (await ws.tools.invoke('wms.picking.create', { orderNos: ['OUT-1'] })) as { pickingNo: string };
    expect(listPickingsWithLines(ws)[0]!.lines[0]!.suggestedLpns.map((row) => row.lpnCode).sort()).toEqual(['P-10', 'P-6']);
    await ws.tools.invoke('wms.picking.pick', {
      pickingNo: created.pickingNo,
      orderNo: 'OUT-1',
      skuCode: 'A-1',
      pickedQty: 16,
      lpnCodes: ['P-6', 'P-10'],
    });
    await ws.tools.invoke('wms.picking.close', { pickingNo: created.pickingNo });
    expect(qty('A-1', 'A-01')).toBe(0);
    expect(lpnStock(ws, 'P-6').lines).toEqual([]);
    expect(lpnStock(ws, 'P-10').lines).toEqual([]);
  });

  it('6 和 10 要 10 时建议那托 10，而不是先拿 6', async () => {
    await put('A-1', 'A-01', 16);
    await pack('P-6', 'A-01', 'A-1', 6);
    await pack('P-10', 'A-01', 'A-1', 10);
    await orderOut('OUT-1', 10);
    await ws.tools.invoke('wms.order.transition', { orderNo: 'OUT-1', to: 'picking' });
    await ws.tools.invoke('wms.picking.create', { orderNos: ['OUT-1'] });
    expect(listPickingsWithLines(ws)[0]!.lines[0]!.suggestedLpns.map((row) => row.lpnCode)).toEqual(['P-10']);
  });

  it('已经确认的托不会再给下一张拣货单，拆开的数量也不能拣', async () => {
    await put('A-1', 'A-01', 20);
    await pack('P-1', 'A-01', 'A-1', 10);
    await pack('P-2', 'A-01', 'A-1', 10);
    await orderOut('OUT-1', 10);
    await orderOut('OUT-2', 10);
    await ws.tools.invoke('wms.order.transition', { orderNo: 'OUT-1', to: 'picking' });
    await ws.tools.invoke('wms.order.transition', { orderNo: 'OUT-2', to: 'picking' });
    const first = (await ws.tools.invoke('wms.picking.create', { orderNos: ['OUT-1'], pickingNo: 'PK-1' })) as {
      pickingNo: string;
    };
    await ws.tools.invoke('wms.picking.pick', {
      pickingNo: first.pickingNo,
      orderNo: 'OUT-1',
      skuCode: 'A-1',
      pickedQty: 10,
      lpnCodes: ['P-1'],
    });
    const second = (await ws.tools.invoke('wms.picking.create', { orderNos: ['OUT-2'], pickingNo: 'PK-2' })) as {
      pickingNo: string;
    };
    expect(listPickingsWithLines(ws).find((row) => row.pickingNo === 'PK-2')!.lines[0]!.suggestedLpns.map((row) => row.lpnCode)).toEqual([
      'P-2',
    ]);
    await expect(
      ws.tools.invoke('wms.picking.pick', {
        pickingNo: second.pickingNo,
        orderNo: 'OUT-2',
        skuCode: 'A-1',
        pickedQty: 4,
      }),
    ).rejects.toThrow(LpnPackedError);
    await expect(
      ws.tools.invoke('wms.picking.pick', {
        pickingNo: second.pickingNo,
        orderNo: 'OUT-2',
        skuCode: 'A-1',
        pickedQty: 10,
        lpnCodes: ['P-1'],
      }),
    ).rejects.toThrow(LpnPickError);
  });

  it('关单前卸了托，关单拒绝', async () => {
    await put('A-1', 'A-01', 10);
    await pack('P-1', 'A-01', 'A-1', 10);
    await orderOut('OUT-1', 10);
    await ws.tools.invoke('wms.order.transition', { orderNo: 'OUT-1', to: 'picking' });
    const created = (await ws.tools.invoke('wms.picking.create', { orderNos: ['OUT-1'] })) as { pickingNo: string };
    await ws.tools.invoke('wms.picking.pick', {
      pickingNo: created.pickingNo,
      orderNo: 'OUT-1',
      skuCode: 'A-1',
      pickedQty: 10,
      lpnCodes: ['P-1'],
    });
    await ws.tools.invoke('wms.lpn.unpack', { lpnCode: 'P-1', skuCode: 'A-1', quantity: 1 });
    await expect(ws.tools.invoke('wms.picking.close', { pickingNo: created.pickingNo })).rejects.toThrow(LpnPickError);
    expect(qty('A-1', 'A-01')).toBe(10);
  });

  it('序列号整托拣出后离开托盘', async () => {
    await ws.tools.invoke('wms.sku.create', { skuCode: 'S-9', name: '序列件', serialTracked: true });
    await ws.tools.invoke('wms.inventory.adjust', {
      skuCode: 'S-9',
      delta: 2,
      serials: ['S-1', 'S-2'],
      locationCode: 'A-01',
      reason: '期初',
    });
    await ws.tools.invoke('wms.lpn.create', { lpnCode: 'P-1', locationCode: 'A-01' });
    await ws.tools.invoke('wms.lpn.pack', {
      lpnCode: 'P-1',
      skuCode: 'S-9',
      quantity: 2,
      serials: ['S-1', 'S-2'],
    });
    await ws.tools.invoke('wms.order.create', {
      direction: 'out',
      orderNo: 'OUT-S',
      lines: [{ skuCode: 'S-9', quantity: 2, locationCode: 'A-01', serials: ['S-1', 'S-2'] }],
    });
    await ws.tools.invoke('wms.order.transition', { orderNo: 'OUT-S', to: 'picking' });
    const created = (await ws.tools.invoke('wms.picking.create', { orderNos: ['OUT-S'] })) as { pickingNo: string };
    await ws.tools.invoke('wms.picking.pick', {
      pickingNo: created.pickingNo,
      orderNo: 'OUT-S',
      skuCode: 'S-9',
      pickedQty: 2,
      lpnCodes: ['P-1'],
    });
    await ws.tools.invoke('wms.picking.close', { pickingNo: created.pickingNo });
    expect(ws.serials.byNo('S-1')).toMatchObject({ status: 'out', lpnId: null });
    expect(ws.serials.byNo('S-2')).toMatchObject({ status: 'out', lpnId: null });
    expect(lpnStock(ws, 'P-1').lines).toEqual([]);
    expect(qty('S-9', 'A-01')).toBe(0);
  });

  it('拣货关着时直接发货也清掉整托', async () => {
    allowDirectShip(ws);
    await put('A-1', 'A-01', 10);
    await pack('P-1', 'A-01', 'A-1', 10);
    await orderOut('OUT-1', 10);
    await ws.tools.invoke('wms.order.transition', { orderNo: 'OUT-1', to: 'shipped' });
    expect(qty('A-1', 'A-01')).toBe(0);
    expect(lpnStock(ws, 'P-1').lines).toEqual([]);
    expect(ws.orders.byNo('OUT-1')?.state).toBe('shipped');
  });

  it('托盘模块关掉后不再按托建议，散件可以拣走', async () => {
    await put('A-1', 'A-01', 10);
    await pack('P-1', 'A-01', 'A-1', 10);
    const patch: PatchOp[] = [{ op: 'replace', path: '/modules/module.lpn/enabled', value: false }];
    const { proposalId } = ws.profile.propose('user:tester', patch, '关托盘');
    ws.profile.confirm(proposalId, 'user:tester');
    await orderOut('OUT-1', 10);
    await ws.tools.invoke('wms.order.transition', { orderNo: 'OUT-1', to: 'picking' });
    const created = (await ws.tools.invoke('wms.picking.create', { orderNos: ['OUT-1'] })) as { pickingNo: string };
    expect(listPickingsWithLines(ws)[0]!.lines[0]!.suggestedLpns).toEqual([]);
    await ws.tools.invoke('wms.picking.pick', {
      pickingNo: created.pickingNo,
      orderNo: 'OUT-1',
      skuCode: 'A-1',
      pickedQty: 10,
    });
    await ws.tools.invoke('wms.picking.close', { pickingNo: created.pickingNo });
    expect(qty('A-1', 'A-01')).toBe(0);
    expect(ws.lpns.lines(ws.lpns.byCode('P-1')!.id)[0]?.quantity).toBe(10);
  });

  it('托盘号留空表示只拣散件，已经装托的数量仍要先卸下', async () => {
    await put('A-1', 'A-01', 10);
    await pack('P-1', 'A-01', 'A-1', 10);
    await orderOut('OUT-1', 10);
    await ws.tools.invoke('wms.order.transition', { orderNo: 'OUT-1', to: 'picking' });
    const created = (await ws.tools.invoke('wms.picking.create', { orderNos: ['OUT-1'] })) as { pickingNo: string };
    await expect(
      ws.tools.invoke('wms.picking.pick', {
        pickingNo: created.pickingNo,
        orderNo: 'OUT-1',
        skuCode: 'A-1',
        pickedQty: 10,
        lpnCodes: [],
      }),
    ).rejects.toThrow(LpnPackedError);
    expect(lpnStock(ws, 'P-1').lines).toEqual([{ skuCode: 'A-1', batchNo: 'DEFAULT', quantity: 10 }]);
  });

  it('确认之后关掉托盘模块，关单仍把这一托清掉', async () => {
    await put('A-1', 'A-01', 10);
    await pack('P-1', 'A-01', 'A-1', 10);
    await orderOut('OUT-1', 10);
    await ws.tools.invoke('wms.order.transition', { orderNo: 'OUT-1', to: 'picking' });
    const created = (await ws.tools.invoke('wms.picking.create', { orderNos: ['OUT-1'] })) as { pickingNo: string };
    await ws.tools.invoke('wms.picking.pick', {
      pickingNo: created.pickingNo,
      orderNo: 'OUT-1',
      skuCode: 'A-1',
      pickedQty: 10,
      lpnCodes: ['P-1'],
    });
    const patch: PatchOp[] = [{ op: 'replace', path: '/modules/module.lpn/enabled', value: false }];
    const { proposalId } = ws.profile.propose('user:tester', patch, '关托盘');
    ws.profile.confirm(proposalId, 'user:tester');
    await ws.tools.invoke('wms.picking.close', { pickingNo: created.pickingNo });
    expect(qty('A-1', 'A-01')).toBe(0);
    expect(ws.lpns.lines(ws.lpns.byCode('P-1')!.id)).toEqual([]);
  });
});

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { OneCore, type PatchOp } from '@one/core';
import {
  CarrierAlreadyExistsError,
  CarrierDisabledError,
  CarrierNotFoundError,
  CarrierOrderError,
  CarrierRequiredError,
  DEFAULT_LOCATION_ID,
  listCarriers,
  listOrdersWithLines,
  listShipments,
  ShipmentNotFoundError,
  WmsDomain,
} from '../src/index.js';
import { allowDirectShip } from './direct-ship.js';

/**
 * module.carrier：承运商档案、出库运单和轨迹。
 * 不改发货本身的库存动作。发货必填只约束本模块的发货登记。
 */

let core: OneCore;
let ws: ReturnType<WmsDomain['workspace']>;

beforeEach(async () => {
  core = OneCore.open(':memory:');
  ws = WmsDomain.attach(core).workspace('ws-carrier');
  await ws.tools.invoke('wms.sku.create', { skuCode: 'A-1', name: '螺丝' });
  allowDirectShip(ws);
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

async function outbound(orderNo: string, qty = 2): Promise<void> {
  await ws.tools.invoke('wms.inventory.adjust', { skuCode: 'A-1', delta: qty, reason: '期初' });
  await ws.tools.invoke('wms.order.create', {
    direction: 'out',
    orderNo,
    lines: [{ skuCode: 'A-1', quantity: qty }],
  });
}

describe('module.carrier', () => {
  it('建档、改资料；种类不能改，编码不能重复', async () => {
    const created = await ws.tools.invoke('wms.carrier.create', {
      carrierCode: 'SF',
      name: '顺丰',
      serviceType: 'express',
      settlement: '月结',
    });
    expect(created).toMatchObject({ carrierCode: 'SF', name: '顺丰', serviceType: 'express' });
    expect(listCarriers(ws)).toEqual([
      expect.objectContaining({ carrierCode: 'SF', name: '顺丰', serviceLabel: '快递', settlement: '月结' }),
    ]);

    await expect(ws.tools.invoke('wms.carrier.create', { carrierCode: 'SF', name: '另一个', serviceType: 'line' })).rejects.toBeInstanceOf(
      CarrierAlreadyExistsError,
    );
    await expect(ws.tools.invoke('wms.carrier.create', { carrierCode: 'AIR', name: '空运', serviceType: 'air' })).rejects.toThrow(
      'serviceType',
    );
    await expect(
      ws.tools.invoke('wms.carrier.update', { carrierCode: 'SF', name: '顺丰速运', serviceType: 'line' }),
    ).rejects.toThrow('种类创建后不能改');
    expect(ws.carriers.byCode('SF')?.name).toBe('顺丰');

    await ws.tools.invoke('wms.carrier.update', { carrierCode: 'SF', name: '顺丰速运', phone: '95538' });
    expect(ws.carriers.byCode('SF')).toMatchObject({ name: '顺丰速运', serviceType: 'express', settlement: '月结', phone: '95538' });
    await expect(ws.tools.invoke('wms.carrier.update', { carrierCode: 'SF', note: '  ' })).rejects.toThrow('TOOL_REJECTED');
  });

  it('登记不改状态；查询只在有运单时带上承运商和运单号', async () => {
    await ws.tools.invoke('wms.carrier.create', { carrierCode: 'SF', name: '顺丰', serviceType: 'express' });
    await outbound('OUT-1');
    const before = onHand();
    await expect(ws.tools.invoke('wms.carrier.assign', { orderNo: 'OUT-1' })).rejects.toThrow('至少登记');
    await expect(ws.tools.invoke('wms.carrier.assign', { orderNo: 'OUT-1', waybillNo: ' ' })).rejects.toThrow('TOOL_REJECTED');

    await ws.tools.invoke('wms.carrier.assign', { orderNo: 'OUT-1', carrierCode: 'SF', waybillNo: 'WB-1', packageCount: 1, grossWeight: 1.25 });
    expect(ws.orders.byNo('OUT-1')?.state).toBe('created');
    expect(onHand()).toBe(before);
    const detail = (await ws.tools.invoke('wms.order.query', { orderNo: 'OUT-1' })) as {
      carrierCode?: string;
      carrierName?: string;
      waybillNo?: string;
    };
    expect(detail).toMatchObject({ carrierCode: 'SF', carrierName: '顺丰', waybillNo: 'WB-1' });
    expect(listOrdersWithLines(ws, 'out').find((order) => order.orderNo === 'OUT-1')).toMatchObject({
      carrierCode: 'SF',
      carrierName: '顺丰',
      waybillNo: 'WB-1',
      state: 'created',
    });

    await outbound('OUT-BARE');
    const bare = (await ws.tools.invoke('wms.order.query', { orderNo: 'OUT-BARE' })) as Record<string, unknown>;
    expect(bare).not.toHaveProperty('carrierCode');
    expect(bare).not.toHaveProperty('waybillNo');
  });

  it('入库单和已取消的出库单不能登记', async () => {
    await ws.tools.invoke('wms.carrier.create', { carrierCode: 'SF', name: '顺丰', serviceType: 'express' });
    await ws.tools.invoke('wms.order.create', { direction: 'in', orderNo: 'IN-1', lines: [{ skuCode: 'A-1', quantity: 1 }] });
    await expect(ws.tools.invoke('wms.carrier.assign', { orderNo: 'IN-1', carrierCode: 'SF' })).rejects.toBeInstanceOf(CarrierOrderError);

    await outbound('OUT-C');
    await ws.tools.invoke('wms.order.cancel', { orderNo: 'OUT-C' });
    await expect(ws.tools.invoke('wms.carrier.assign', { orderNo: 'OUT-C', carrierCode: 'SF' })).rejects.toThrow('已取消');
  });

  it('发货登记扣库存；必填只拦住本工具，原有发货动作仍可直接走', async () => {
    await ws.tools.invoke('wms.carrier.create', { carrierCode: 'SF', name: '顺丰', serviceType: 'express' });
    await outbound('OUT-1', 4);
    patch([{ op: 'replace', path: '/modules/module.carrier/settings/requireCarrierOnShip', value: true }], '发货登记必填');

    await expect(ws.tools.invoke('wms.carrier.ship', { orderNo: 'OUT-1', carrierCode: 'SF' })).rejects.toBeInstanceOf(CarrierRequiredError);
    expect(ws.orders.byNo('OUT-1')?.state).toBe('created');
    expect(onHand()).toBe(4);
    expect(ws.carriers.byOrderId(ws.orders.byNo('OUT-1')!.id)).toBeUndefined();

    await expect(ws.tools.invoke('wms.carrier.ship', { orderNo: 'OUT-1', carrierCode: 'NOPE', waybillNo: 'WB-1' })).rejects.toBeInstanceOf(
      CarrierNotFoundError,
    );
    expect(ws.orders.byNo('OUT-1')?.state).toBe('created');

    await ws.tools.invoke('wms.carrier.ship', { orderNo: 'OUT-1', carrierCode: 'SF', waybillNo: 'WB-1', packageCount: 2 });
    expect(ws.orders.byNo('OUT-1')?.state).toBe('shipped');
    expect(onHand()).toBe(0);
    expect(listShipments(ws, { waybillNo: 'WB-1' })).toEqual([
      expect.objectContaining({ orderNo: 'OUT-1', carrierCode: 'SF', waybillNo: 'WB-1', packageCount: 2, tracks: [] }),
    ]);

    await outbound('OUT-DIRECT', 1);
    await ws.tools.invoke('wms.order.transition', { orderNo: 'OUT-DIRECT', to: 'shipped' });
    expect(ws.orders.byNo('OUT-DIRECT')?.state).toBe('shipped');
    expect(ws.carriers.byOrderId(ws.orders.byNo('OUT-DIRECT')!.id)).toBeUndefined();
    await expect(ws.tools.invoke('wms.carrier.ship', { orderNo: 'OUT-DIRECT', waybillNo: 'WB-9' })).rejects.toBeInstanceOf(
      CarrierRequiredError,
    );
    await ws.tools.invoke('wms.carrier.ship', { orderNo: 'OUT-DIRECT', carrierCode: 'SF', waybillNo: 'WB-9' });
    expect(ws.orders.byNo('OUT-DIRECT')?.state).toBe('shipped');
    expect(onHand()).toBe(0);
    expect(listShipments(ws, { orderNo: 'OUT-DIRECT' })[0]).toMatchObject({ waybillNo: 'WB-9', carrierCode: 'SF' });
  });

  it('关着必填时，只发货不填运单也能过；已发货再补只改运单', async () => {
    await outbound('OUT-BARE', 3);
    const shipped = await ws.tools.invoke('wms.carrier.ship', { orderNo: 'OUT-BARE' });
    expect(ws.orders.byNo('OUT-BARE')?.state).toBe('shipped');
    expect(onHand()).toBe(0);
    expect(shipped).toMatchObject({ orderNo: 'OUT-BARE', carrierCode: null, waybillNo: null, tracks: [] });
    expect(ws.carriers.listShipments()).toEqual([]);

    await ws.tools.invoke('wms.carrier.create', { carrierCode: 'ZX', name: '专线甲', serviceType: 'line' });
    await ws.tools.invoke('wms.carrier.assign', { orderNo: 'OUT-BARE', carrierCode: 'ZX', grossWeight: 0 });
    expect(ws.orders.byNo('OUT-BARE')?.state).toBe('shipped');
    expect(onHand()).toBe(0);
    expect(ws.carriers.byOrderId(ws.orders.byNo('OUT-BARE')!.id)).toMatchObject({ grossWeight: 0, carrierId: ws.carriers.byCode('ZX')!.id });
  });

  it('轨迹按时间排；没有运单不能补', async () => {
    await ws.tools.invoke('wms.carrier.create', { carrierCode: 'SF', name: '顺丰', serviceType: 'pickup' });
    await outbound('OUT-1');
    await expect(ws.tools.invoke('wms.carrier.trackAdd', { orderNo: 'OUT-1', node: 'picked_up' })).rejects.toBeInstanceOf(
      ShipmentNotFoundError,
    );
    await ws.tools.invoke('wms.carrier.assign', { orderNo: 'OUT-1', carrierCode: 'SF' });
    await ws.tools.invoke('wms.carrier.trackAdd', { orderNo: 'OUT-1', node: 'picked_up', note: '网点' });
    await ws.tools.invoke('wms.carrier.trackAdd', { orderNo: 'OUT-1', node: 'signed' });
    await expect(ws.tools.invoke('wms.carrier.trackAdd', { orderNo: 'OUT-1', node: 'lost' })).rejects.toThrow('node');
    const [row] = listShipments(ws, { carrierCode: 'SF' });
    expect(row?.tracks.map((track) => track.label)).toEqual(['揽收', '签收']);
    expect(row?.tracks[0]).toMatchObject({ node: 'picked_up', note: '网点' });
  });

  it('关掉模块后工具拒绝，档案还在，发货不受影响', async () => {
    await ws.tools.invoke('wms.carrier.create', { carrierCode: 'SF', name: '顺丰', serviceType: 'express' });
    await outbound('OUT-1');
    await ws.tools.invoke('wms.carrier.assign', { orderNo: 'OUT-1', carrierCode: 'SF', waybillNo: 'WB-1' });
    patch([{ op: 'replace', path: '/modules/module.carrier/enabled', value: false }], '关掉承运商');

    await expect(ws.tools.invoke('wms.carrier.query', {})).rejects.toBeInstanceOf(CarrierDisabledError);
    await expect(ws.tools.invoke('wms.carrier.assign', { orderNo: 'OUT-1', waybillNo: 'WB-2' })).rejects.toBeInstanceOf(CarrierDisabledError);
    expect(ws.carriers.byCode('SF')?.name).toBe('顺丰');
    const detail = (await ws.tools.invoke('wms.order.query', { orderNo: 'OUT-1' })) as { carrierCode?: string; waybillNo?: string };
    expect(detail).toMatchObject({ carrierCode: 'SF', waybillNo: 'WB-1' });

    await ws.tools.invoke('wms.order.transition', { orderNo: 'OUT-1', to: 'shipped' });
    expect(ws.orders.byNo('OUT-1')?.state).toBe('shipped');
    expect(onHand()).toBe(0);
  });

  it('重放后档案、运单和轨迹都还在', async () => {
    await ws.tools.invoke('wms.carrier.create', { carrierCode: 'SF', name: '顺丰', serviceType: 'express', contact: '小陈' });
    await outbound('OUT-1');
    await ws.tools.invoke('wms.carrier.assign', { orderNo: 'OUT-1', carrierCode: 'SF', waybillNo: 'WB-1' });
    await ws.tools.invoke('wms.carrier.trackAdd', { orderNo: 'OUT-1', node: 'in_transit' });
    const carrierId = ws.carriers.byCode('SF')!.id;

    ws.replay();

    expect(ws.carriers.byCode('SF')).toMatchObject({ id: carrierId, name: '顺丰', contact: '小陈', serviceType: 'express' });
    expect(listShipments(ws, { orderNo: 'OUT-1' })[0]).toMatchObject({
      carrierCode: 'SF',
      waybillNo: 'WB-1',
      tracks: [expect.objectContaining({ node: 'in_transit', label: '中转' })],
    });
    expect(onHand()).toBe(2);
  });
});

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { OneCore } from '@one/core';
import { PickingCloseSplitError, WaveEffectSplitError, WmsDomain } from '../src/index.js';
import { releaseFlowGates } from './direct-ship.js';

/**
 * 字段条件让同一张作业单里的出库单走向不同结果时，整次命令零事件。
 */

let core: OneCore;
let ws: ReturnType<WmsDomain['workspace']>;

beforeEach(() => {
  core = OneCore.open(':memory:');
  ws = WmsDomain.attach(core).workspace('ws-when');
});

afterEach(() => {
  core.close();
});

function countEvents(): number {
  let n = 0;
  ws.events.forEach(() => {
    n += 1;
  });
  return n;
}

function setModule(id: string, enabled: boolean): void {
  const { proposalId } = ws.profile.propose(
    'user:tester',
    [{ op: 'replace', path: `/modules/${id}/enabled`, value: enabled }],
    '测试开关',
  );
  ws.profile.confirm(proposalId, 'user:tester');
}

function replaceOutbound(edit: (edges: Record<string, unknown>[]) => void): void {
  const edges = ws.profile.getSnapshot().workflows.outbound!.transitions.map((edge) => ({ ...edge }));
  edit(edges);
  const { proposalId } = ws.profile.propose(
    'user:tester',
    [{ op: 'replace', path: '/workflows/outbound/transitions', value: edges }],
    '测试字段条件',
  );
  ws.profile.confirm(proposalId, 'user:tester');
}

async function stock(skuCode: string, qty: number): Promise<void> {
  const created = (await ws.tools.invoke('wms.order.create', {
    direction: 'in',
    lines: [{ skuCode, quantity: qty }],
  })) as { orderNo: string };
  await ws.tools.invoke('wms.order.transition', { orderNo: created.orderNo, to: 'received' });
  await ws.tools.invoke('wms.order.putaway', { orderNo: created.orderNo });
  await ws.tools.invoke('wms.order.transition', { orderNo: created.orderNo, to: 'done' });
}

describe('字段条件分裂时零事件', () => {
  it('波次两单进入拣货的效果不同，整波不写事件', async () => {
    setModule('module.qc', false);
    setModule('module.wave', true);
    setModule('module.picking', true);
    await ws.tools.invoke('wms.sku.create', { skuCode: 'A-1', name: '螺丝' });
    await stock('A-1', 20);
    const low = (await ws.tools.invoke('wms.order.create', {
      direction: 'out',
      priority: 1,
      lines: [{ skuCode: 'A-1', quantity: 1 }],
    })) as { orderNo: string };
    const high = (await ws.tools.invoke('wms.order.create', {
      direction: 'out',
      priority: 9,
      lines: [{ skuCode: 'A-1', quantity: 1 }],
    })) as { orderNo: string };
    const wave = (await ws.tools.invoke('wms.wave.create', { orderNos: [low.orderNo, high.orderNo] })) as {
      waveNo: string;
    };
    replaceOutbound((edges) => {
      const index = edges.findIndex((edge) => edge.from === 'waved' && edge.to === 'picking');
      edges[index] = {
        ...edges[index],
        when: { op: 'cmp', field: 'priority', cmp: 'gte', value: 5 },
        effect: 'check',
      };
      edges.push({
        from: 'waved',
        to: 'picking',
        when: { op: 'cmp', field: 'priority', cmp: 'lt', value: 5 },
        effect: 'none',
      });
    });
    const before = countEvents();
    await expect(ws.tools.invoke('wms.wave.pick', { waveNo: wave.waveNo })).rejects.toMatchObject({
      code: 'WMS_WAVE_EFFECT_SPLIT',
    });
    await expect(ws.tools.invoke('wms.wave.pick', { waveNo: wave.waveNo })).rejects.toBeInstanceOf(WaveEffectSplitError);
    expect(countEvents()).toBe(before);
    expect(ws.waves.byNo(wave.waveNo)?.state).toBe('open');
  });

  it('拣货关单两单目标不同，零事件', async () => {
    releaseFlowGates(ws);
    setModule('module.picking', true);
    await ws.tools.invoke('wms.sku.create', { skuCode: 'A-1', name: '螺丝' });
    await ws.tools.invoke('wms.sku.create', { skuCode: 'B-2', name: '螺母' });
    await stock('A-1', 10);
    await stock('B-2', 10);
    const low = (await ws.tools.invoke('wms.order.create', {
      direction: 'out',
      priority: 1,
      lines: [{ skuCode: 'A-1', quantity: 1 }],
    })) as { orderNo: string };
    const high = (await ws.tools.invoke('wms.order.create', {
      direction: 'out',
      priority: 9,
      lines: [{ skuCode: 'B-2', quantity: 1 }],
    })) as { orderNo: string };
    await ws.tools.invoke('wms.order.transition', { orderNo: low.orderNo, to: 'picking' });
    await ws.tools.invoke('wms.order.transition', { orderNo: high.orderNo, to: 'picking' });
    const picking = (await ws.tools.invoke('wms.picking.create', { orderNos: [low.orderNo, high.orderNo] })) as {
      pickingNo: string;
    };
    await ws.tools.invoke('wms.picking.pick', {
      pickingNo: picking.pickingNo,
      orderNo: low.orderNo,
      skuCode: 'A-1',
      pickedQty: 1,
    });
    await ws.tools.invoke('wms.picking.pick', {
      pickingNo: picking.pickingNo,
      orderNo: high.orderNo,
      skuCode: 'B-2',
      pickedQty: 1,
    });
    replaceOutbound((edges) => {
      const index = edges.findIndex((edge) => edge.from === 'picking' && edge.to === 'picked');
      edges[index] = { ...edges[index], when: { op: 'cmp', field: 'priority', cmp: 'lt', value: 5 } };
    });
    const before = countEvents();
    await expect(ws.tools.invoke('wms.picking.close', { pickingNo: picking.pickingNo })).rejects.toMatchObject({
      code: 'PICKING_CLOSE_SPLIT',
    });
    await expect(ws.tools.invoke('wms.picking.close', { pickingNo: picking.pickingNo })).rejects.toBeInstanceOf(
      PickingCloseSplitError,
    );
    expect(countEvents()).toBe(before);
    expect(ws.orders.byNo(low.orderNo)?.state).toBe('picking');
    expect(ws.orders.byNo(high.orderNo)?.state).toBe('picking');
  });
});

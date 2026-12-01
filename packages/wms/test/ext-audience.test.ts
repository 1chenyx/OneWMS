import { afterEach, describe, expect, it } from 'vitest';
import { OneCore, withPlatformRole } from '@one/core';
import { WmsDomain, redactEntityRecords } from '../src/index.js';

let core: OneCore;

afterEach(() => {
  core?.close();
  delete process.env.ONE_TRUST_ACTOR_HEADER;
});

function grant(ws: ReturnType<WmsDomain['workspace']>, entity: string): void {
  const { proposalId } = ws.profile.propose(
    'user:tester',
    [
      {
        op: 'add',
        path: `/schema/entities/${entity}/extensions/-`,
        value: { key: 'cost_note', label: '成本备注', type: 'string', providedBy: 'core', visibleTo: ['admin', 'owner'] },
      },
    ],
    '受众',
  );
  ws.profile.confirm(proposalId, 'user:tester');
}

describe('extData 按 visibleTo 隐藏', () => {
  it('clerk 读不到也写不掉，admin 改得掉，没有角色时工具结果仍带着', async () => {
    core = OneCore.open(':memory:');
    const ws = WmsDomain.attach(core).workspace('ws-aud');
    grant(ws, 'sku');
    grant(ws, 'product');
    await ws.tools.invoke('wms.sku.create', {
      skuCode: 'A-1',
      name: '螺丝',
      extData: { cost_note: 'secret', color: 'red' },
    });
    await ws.tools.invoke('wms.product.create', {
      productCode: 'P-1',
      name: '衬衫',
      extData: { cost_note: 'secret', color: 'red' },
    });

    const openList = (await ws.tools.invoke('wms.product.list', {})) as {
      products: { extData: Record<string, unknown> }[];
    };
    expect(openList.products[0]?.extData).toMatchObject({ cost_note: 'secret', color: 'red' });

    process.env.ONE_TRUST_ACTOR_HEADER = '1';
    const clerkSeen = await withPlatformRole('clerk', async () => {
      const listed = (await ws.tools.invoke('wms.product.list', {})) as {
        products: { extData: Record<string, unknown> }[];
      };
      return {
        product: listed.products[0]?.extData,
        sku: redactEntityRecords(ws, 'sku', [ws.skus.byCode('A-1')!])[0]?.extData,
      };
    });
    expect(clerkSeen.product).toEqual({ color: 'red' });
    expect(clerkSeen.sku).toEqual({ color: 'red' });

    await withPlatformRole('clerk', async () => {
      await ws.tools.invoke('wms.sku.update', { skuCode: 'A-1', extData: { color: 'blue' } });
    });
    expect(ws.skus.byCode('A-1')?.extData).toEqual({ cost_note: 'secret', color: 'blue' });

    await withPlatformRole('admin', async () => {
      await ws.tools.invoke('wms.sku.update', { skuCode: 'A-1', extData: { cost_note: 'changed', color: 'blue' } });
    });
    expect(ws.skus.byCode('A-1')?.extData).toEqual({ cost_note: 'changed', color: 'blue' });

    const ownerSeen = await withPlatformRole('owner', () =>
      redactEntityRecords(ws, 'sku', [ws.skus.byCode('A-1')!])[0]?.extData,
    );
    expect(ownerSeen).toEqual({ cost_note: 'changed', color: 'blue' });
  });
});

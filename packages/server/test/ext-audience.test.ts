import { afterEach, describe, expect, it } from 'vitest';
import { withPlatformRole } from '@one/core';
import { createApp, createAppContext, type AppContext } from '../src/index.js';

let ctx: AppContext | undefined;

afterEach(() => {
  ctx?.close();
  ctx = undefined;
  delete process.env.ONE_TRUST_ACTOR_HEADER;
});

describe('GET /api/skus 按 visibleTo 隐藏 extData', () => {
  it('clerk 的响应没有 cost_note，owner 有', async () => {
    ctx = createAppContext({ dbPath: ':memory:', workspaceId: 'ws-aud' });
    const app = createApp(ctx);
    const { proposalId } = ctx.ws.profile.propose('user:tester', [
      {
        op: 'add',
        path: '/schema/entities/sku/extensions/-',
        value: { key: 'cost_note', label: '成本备注', type: 'string', providedBy: 'core', visibleTo: ['admin', 'owner'] },
      },
    ]);
    ctx.ws.profile.confirm(proposalId, 'user:tester');
    await ctx.ws.tools.invoke('wms.sku.create', {
      skuCode: 'A-1',
      name: '螺丝',
      extData: { cost_note: 'secret', color: 'red' },
    });

    process.env.ONE_TRUST_ACTOR_HEADER = '1';
    const clerk = await withPlatformRole('clerk', async () => {
      const res = await app.request('/api/skus?skuCode=A-1');
      expect(res.status).toBe(200);
      return (await res.json()) as { extData: Record<string, unknown> }[];
    });
    expect(clerk[0]?.extData).toEqual({ color: 'red' });
    expect(JSON.stringify(clerk)).not.toContain('secret');

    const owner = await withPlatformRole('owner', async () => {
      const res = await app.request('/api/skus?skuCode=A-1');
      return (await res.json()) as { extData: Record<string, unknown> }[];
    });
    expect(owner[0]?.extData).toEqual({ cost_note: 'secret', color: 'red' });
  });
});

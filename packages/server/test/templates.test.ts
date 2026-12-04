import { afterEach, describe, expect, it } from 'vitest';
import { createApp, createAppContext, type AppContext } from '../src/index.js';

/**
 * 局域网模板目录：两份官方模板，清单不带正文，未知 id 是 404。
 */

let ctx: AppContext | undefined;
afterEach(() => {
  ctx?.close();
  ctx = undefined;
});

function setup() {
  ctx = createAppContext({ dbPath: ':memory:', workspaceId: 'ws-templates' });
  return createApp(ctx);
}

describe('GET /api/templates', () => {
  it('列出两份官方模板，清单不带正文', async () => {
    const app = setup();
    const res = await app.request('/api/templates');
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      templates: Array<{ id: string; name: string; modules: string[]; document?: unknown }>;
    };
    expect(body.templates.map((row) => row.id)).toEqual(['ecommerce', 'food-qc']);
    expect(body.templates[0]).toMatchObject({ name: '标准电商仓', version: '2.0.0' });
    expect(body.templates[0]?.modules).toContain('module.carrier');
    expect(body.templates[0]?.modules).toContain('module.wave');
    expect(body.templates[0]?.modules).not.toContain('module.qc');
    expect(body.templates[1]?.modules).toContain('module.qc');
    expect(body.templates[1]?.modules).not.toContain('module.wave');
    expect(body.templates[1]?.modules).not.toContain('module.pack');
    expect(body.templates[0]).not.toHaveProperty('document');
    expect(body.templates[1]).not.toHaveProperty('document');
  });

  it('下载食品质检仓，仓库编码是 FD', async () => {
    const app = setup();
    const res = await app.request('/api/templates/food-qc');
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      template: {
        document: {
          schema: string;
          apply: { modules: string };
          modules: Record<string, { enabled: boolean; settings: Record<string, unknown> }>;
          warehouse: { warehouseCode: string };
        };
      };
    };
    expect(body.template.document.schema).toBe('one.warehouse-template');
    expect(body.template.document.apply.modules).toBe('exact');
    expect(body.template.document.warehouse.warehouseCode).toBe('FD');
    expect(body.template.document.modules['module.qc']?.enabled).toBe(true);
    expect(body.template.document.modules['module.wave']?.enabled).toBe(false);
    expect(body.template.document.modules['module.pack']?.enabled).toBe(false);
    expect(body.template.document.modules['module.carrier']?.enabled).toBe(false);
    expect(body.template.document.modules['core.wms']?.enabled).toBe(true);
    expect(body.template.document.modules['module.zone']?.settings.enabledKinds).toEqual([
      'receiving',
      'qc',
      'storage',
      'picking',
      'defective',
    ]);
  });

  it('没有的模板是 404', async () => {
    const app = setup();
    const res = await app.request('/api/templates/missing');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ code: 'TEMPLATE_NOT_FOUND', message: '没有这个模板' });
  });
});

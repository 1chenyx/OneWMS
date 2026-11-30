import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, afterEach } from 'vitest';
import { agentToolCatalog } from '@one/ai';
import type { ModuleManifest } from '@one/core';
import { createApp, createAppContext, type AppContext } from '../src/index.js';

/**
 * B.7 / CS-05：客户可抄的纯 JSON 不进种子。
 * 断言走现有提议确认、/api/dyn、工具目录与 /api/ui/pages，不依赖 settings 渲染器。
 * 停用只应收起目录；卸载不摘总线（不调用 unregister）。
 */

let ctx: AppContext | undefined;
afterEach(() => {
  ctx?.close();
  ctx = undefined;
});

const MODULE = 'example.asset';
const TYPE = 'asset';
const RECORD = `dyn.${MODULE}.${TYPE}`;
const PAGE = `ui.${MODULE}.assets`;
const VERBS = ['list', 'get', 'create', 'update', 'delete'] as const;
const TOOL_IDS = VERBS.map((verb) => `${RECORD}.${verb}`);

const fixturePath = fileURLToPath(new URL('./fixtures/example-module.json', import.meta.url));

function readManifest(): ModuleManifest {
  return JSON.parse(readFileSync(fixturePath, 'utf8')) as ModuleManifest;
}

function boot(): ReturnType<typeof createApp> {
  ctx = createAppContext({ dbPath: ':memory:', workspaceId: 'ws-example-module' });
  return createApp(ctx);
}

/** 读 fixture，走 dyn.module.register 提议再确认。不直接 install。 */
function installFromFixture(): ModuleManifest {
  const manifest = readManifest();
  expect(manifest.id).toBe(MODULE);
  expect(manifest.records?.map((record) => record.id)).toEqual([RECORD]);
  expect(manifest.records?.[0]?.fields).toEqual([
    expect.objectContaining({ key: 'name', type: 'string', queryable: true }),
    expect.objectContaining({ key: 'qty', type: 'number' }),
  ]);
  expect(manifest.ui?.pages?.map((page) => ({ id: page.id, kind: page.kind, record: page.record }))).toEqual([
    { id: PAGE, kind: 'record-list', record: RECORD },
  ]);
  expect(manifest.workflows).toBeUndefined();
  expect(manifest.tools).toBeUndefined();
  const properties = manifest.settings?.schema.properties ?? {};
  for (const prop of Object.values(properties)) {
    expect(['string', 'number', 'integer', 'boolean']).toContain(prop.type);
  }
  expect(ctx!.ws.modules.listInstalled().some((mod) => mod.id === MODULE)).toBe(false);
  const { proposalId } = ctx!.ws.modules.proposeInstall(manifest, { proposedBy: 'user:test' });
  expect(ctx!.ws.profile.getProposal(proposalId).kind).toBe('dyn.module.register');
  ctx!.ws.profile.confirm(proposalId, 'user:test');
  return manifest;
}

function disableModule(): void {
  const { proposalId } = ctx!.ws.profile.propose('user:test', [
    { op: 'replace', path: `/modules/${MODULE}/enabled`, value: false },
  ]);
  ctx!.ws.profile.confirm(proposalId);
}

const json = { 'content-type': 'application/json' };

interface UiPage {
  id: string;
  kind: string;
  record: {
    id: string;
    module: string;
    type: string;
    fields: Array<{ key: string; label: string; type?: string; queryable: boolean; description?: string }>;
    tools: Record<string, string>;
  };
}

async function pages(app: ReturnType<typeof createApp>): Promise<UiPage[]> {
  const res = await app.request('/api/ui/pages');
  expect(res.status).toBe(200);
  return ((await res.json()) as { pages: UiPage[] }).pages;
}

function catalogIds(): string[] {
  return agentToolCatalog(ctx!.ws).map((tool) => tool.id);
}

function busIds(): string[] {
  return ctx!.ws.tools.list().map((tool) => tool.id);
}

describe('example.asset fixture', () => {
  it('提议并确认后，POST /api/dyn/example.asset/asset 写入、GET 读回', async () => {
    const app = boot();
    installFromFixture();
    const created = await app.request(`/api/dyn/${MODULE}/${TYPE}`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ recordId: 'A1', data: { name: '叉车', qty: 2 } }),
    });
    expect(created.status).toBe(201);
    expect(((await created.json()) as { recordId: string }).recordId).toBe('A1');

    const got = await app.request(`/api/dyn/${MODULE}/${TYPE}/A1`);
    expect(got.status).toBe(200);
    const row = (await got.json()) as { recordId: string; data: { name: string; qty: number } };
    expect(row.recordId).toBe('A1');
    expect(row.data).toEqual({ name: '叉车', qty: 2 });
  });

  it('五个 dyn.* 工具在总线上；启用时进目录，停用后退出；卸载不摘总线', () => {
    boot();
    installFromFixture();
    for (const id of TOOL_IDS) {
      expect(busIds()).toContain(id);
      expect(catalogIds()).toContain(id);
    }

    disableModule();
    for (const id of TOOL_IDS) {
      expect(busIds()).toContain(id);
      expect(catalogIds()).not.toContain(id);
    }

    ctx!.ws.modules.uninstall(MODULE);
    for (const id of TOOL_IDS) {
      expect(busIds()).toContain(id);
    }
  });

  it('已安装时 /api/ui/pages 含该页且列与工具 id 与 manifest 一致，卸载后消失', async () => {
    const app = boot();
    expect(await pages(app)).toEqual([]);
    const manifest = installFromFixture();
    const record = manifest.records?.[0];
    expect(record).toBeDefined();

    const list = await pages(app);
    expect(list.map((page) => page.id)).toEqual([PAGE]);
    const page = list[0];
    expect(page.kind).toBe('record-list');
    expect(page.record.id).toBe(RECORD);
    expect(page.record.module).toBe(MODULE);
    expect(page.record.type).toBe(TYPE);
    expect(page.record.fields).toEqual(
      record!.fields.map((field) => ({
        key: field.key,
        label: field.label,
        ...(field.type ? { type: field.type } : {}),
        queryable: field.queryable === true,
        ...(field.description ? { description: field.description } : {}),
      })),
    );
    expect(page.record.tools).toEqual({
      list: `${RECORD}.list`,
      get: `${RECORD}.get`,
      create: `${RECORD}.create`,
      update: `${RECORD}.update`,
      delete: `${RECORD}.delete`,
    });

    ctx!.ws.modules.uninstall(MODULE);
    expect(await pages(app)).toEqual([]);
  });
});

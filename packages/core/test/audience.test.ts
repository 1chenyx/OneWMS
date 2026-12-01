import { describe, it, expect, afterEach } from 'vitest';
import { OneCore, SCHEMA_VERSION, StaleProposalError } from '../src/index.js';

let core: OneCore;
let ws: ReturnType<OneCore['workspace']>;

afterEach(() => {
  core?.close();
});

function open(): void {
  core = OneCore.open(':memory:');
  ws = core.workspace('ws-aud');
}

function fieldIndex(entity: string, key: string): number {
  const extensions = ws.profile.getSnapshot().schema.entities[entity]?.extensions ?? [];
  return extensions.findIndex((field) => field.key === key);
}

describe('字段受众', () => {
  it('新库是 v7；只有旧事件时 visible_to 为空，快照不带 visibleTo', () => {
    open();
    expect(core.exposeDb().pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBe(7);
    ws.fields.provide('core', { entity: 'sku', key: 'spec', label: '规格', dataType: 'string', sharing: 'shared' });
    const provided = JSON.stringify(
      [...events()].find((event) => event.type === 'registry.field.provided')?.payload,
    );
    ws.replay();
    const row = core
      .exposeDb()
      .prepare(`SELECT visible_to FROM field_registry WHERE workspace_id = ? AND field_key = ?`)
      .get('ws-aud', 'spec') as { visible_to: string | null };
    expect(row.visible_to).toBeNull();
    expect(ws.fields.get('sku', 'spec')?.visibleTo).toBeUndefined();
    expect(ws.profile.getSnapshot().schema.entities.sku.extensions.find((field) => field.key === 'spec')?.visibleTo).toBeUndefined();
    expect(JSON.stringify([...events()].find((event) => event.type === 'registry.field.provided')?.payload)).toBe(provided);
  });

  it('replace visibleTo 进入快照和影响报告；其它段仍拒绝；重放后列还在', () => {
    open();
    ws.fields.provide('core', { entity: 'sku', key: 'spec', label: '规格', dataType: 'string', sharing: 'shared' });
    const index = fieldIndex('sku', 'spec');
    expect(() =>
      ws.profile.propose('ai:test', [{ op: 'replace', path: `/schema/entities/sku/extensions/${index}/label`, value: '新名' }]),
    ).toThrow(/只允许 replace/);
    expect(() =>
      ws.profile.propose('ai:test', [{ op: 'replace', path: `/schema/entities/sku/extensions/${index}/visibleTo`, value: ['viewer'] }]),
    ).toThrow(/不能只有 viewer/);

    const { proposalId, report } = ws.profile.propose('ai:test', [
      { op: 'replace', path: `/schema/entities/sku/extensions/${index}/visibleTo`, value: ['admin', 'owner'] },
    ]);
    expect(report.items.some((item) => item.kind === 'field.audience' && item.target === 'sku.spec')).toBe(true);
    expect(report.summary).toContain('角色');
    ws.profile.confirm(proposalId, 'user:tester');
    expect(ws.profile.getSnapshot().schema.entities.sku.extensions.find((field) => field.key === 'spec')?.visibleTo).toEqual([
      'admin',
      'owner',
    ]);
    const payloads = [...events()].map((event) => JSON.stringify(event.payload));
    ws.replay();
    expect(ws.fields.get('sku', 'spec')?.visibleTo).toEqual(['admin', 'owner']);
    expect([...events()].map((event) => JSON.stringify(event.payload))).toEqual(payloads);
  });

  it('并发改了受众之后，改 visible 的旧提议过期', () => {
    open();
    ws.fields.provide('core', { entity: 'sku', key: 'spec', label: '规格', dataType: 'string', sharing: 'shared' });
    const index = fieldIndex('sku', 'spec');
    const hide = ws.profile.propose('ai:test', [
      { op: 'replace', path: `/schema/entities/sku/extensions/${index}/visible`, value: false },
    ]);
    const audience = ws.profile.propose('ai:test', [
      { op: 'replace', path: `/schema/entities/sku/extensions/${index}/visibleTo`, value: ['clerk', 'admin', 'owner'] },
    ]);
    ws.profile.confirm(audience.proposalId, 'user:tester');
    expect(() => ws.profile.confirm(hide.proposalId, 'user:tester')).toThrow(StaleProposalError);
    expect(ws.fields.get('sku', 'spec')?.visible).toBe(true);
    expect(ws.fields.get('sku', 'spec')?.visibleTo).toEqual(['clerk', 'admin', 'owner']);
  });
});

function* events(): Generator<{ type: string; payload: unknown }> {
  const found: { type: string; payload: unknown }[] = [];
  ws.events.forEach((event) => {
    found.push({ type: event.type, payload: event.payload });
  });
  yield* found;
}

import { describe, it, expect, afterEach } from 'vitest';
import { OneCore, ProfileValidationError } from '@one/core';
import { WmsDomain } from '../src/index.js';

/**
 * 对接配置和仓库配置各走各的提议工具。
 * profile.propose 拒绝对接路径；integration.propose 只接受对接路径。
 * 领域服务 ws.profile.propose 仍两边都能写，测试夹具不用绕工具。
 */

let core: OneCore;

afterEach(() => {
  core?.close();
});

const integrationPatch = [
  { op: 'add' as const, path: '/modules/module.integration', value: { enabled: false, settings: {} } },
];

describe('对接提议和仓库配置提议分开', () => {
  it('profile.propose 拒绝对接路径，不生成提议', async () => {
    core = OneCore.open(':memory:');
    const ws = WmsDomain.attach(core).workspace('ws-integration-propose');
    const before = ws.profile.listPending().length;

    await expect(
      ws.tools.invoke('profile.propose', { patch: integrationPatch, note: '想改对接' }),
    ).rejects.toBeInstanceOf(ProfileValidationError);
    expect(ws.profile.listPending()).toHaveLength(before);

    const direct = ws.profile.propose('user:tester', integrationPatch, '夹具直接写');
    expect(direct.proposalId).toBeTruthy();
  });

  it('integration.propose 拒绝仓库配置，也不接受空补丁或混在一起的补丁', async () => {
    core = OneCore.open(':memory:');
    const ws = WmsDomain.attach(core).workspace('ws-integration-propose');
    const before = ws.profile.listPending().length;

    await expect(
      ws.tools.invoke('integration.propose', {
        patch: [{ op: 'replace', path: '/modules/module.putaway/enabled', value: false }],
      }),
    ).rejects.toThrow(/profile\.propose/);

    await expect(ws.tools.invoke('integration.propose', { patch: [] })).rejects.toBeInstanceOf(ProfileValidationError);

    await expect(
      ws.tools.invoke('integration.propose', {
        patch: [...integrationPatch, { op: 'replace', path: '/modules/module.putaway/enabled', value: false }],
      }),
    ).rejects.toBeInstanceOf(ProfileValidationError);

    expect(ws.profile.listPending()).toHaveLength(before);
  });

  it('integration.propose 只生成对接提议，确认后才写上', async () => {
    core = OneCore.open(':memory:');
    const ws = WmsDomain.attach(core).workspace('ws-integration-propose');

    const result = (await ws.tools.invoke('integration.propose', {
      patch: integrationPatch,
      note: '装上对接',
    })) as { proposalId: string; pendingConfirm: boolean };

    expect(result.pendingConfirm).toBe(true);
    expect(ws.profile.getSnapshot().modules['module.integration']).toBeUndefined();

    ws.profile.confirm(result.proposalId, 'user:tester');
    expect(ws.profile.getSnapshot().modules['module.integration']).toMatchObject({
      enabled: false,
      settings: {},
    });
  });
});

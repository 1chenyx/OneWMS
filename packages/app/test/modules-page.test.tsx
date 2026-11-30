import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp, ConfigProvider } from 'antd';
import type { ModuleCapability, ProfileSnapshot } from '@one/core';
import ModulesPage from '../src/pages/ModulesPage';

/**
 * 模块页：一张卡片一个开关，写明打开后出现在哪里。
 * 声明式模块的参数表单限制只在客户端。不断言服务端会拒绝同一份补丁。
 */

const harness = vi.hoisted(() => {
  const proposeMock = vi.fn();
  const confirmMock = vi.fn();
  const rejectMock = vi.fn();
  const state: { snapshot: ProfileSnapshot | null } = { snapshot: null };
  return { proposeMock, confirmMock, rejectMock, state };
});

vi.mock('../src/api/hooks', () => ({
  useProfileSnapshot: () => ({ isLoading: false, isError: false, data: harness.state.snapshot }),
  useProfileCatalog: () => ({ data: undefined }),
  useProposeProfile: () => ({ mutateAsync: harness.proposeMock, isPending: false }),
  useConfirmProposal: () => ({ mutateAsync: harness.confirmMock, isPending: false }),
  useRejectProposal: () => ({ mutate: harness.rejectMock, isPending: false }),
}));

const wrap = (ui: ReactNode) => (
  <ConfigProvider button={{ autoInsertSpace: false }}>
    <AntApp>{ui}</AntApp>
  </ConfigProvider>
);

beforeEach(() => {
  harness.proposeMock.mockReset();
  harness.confirmMock.mockReset();
  harness.rejectMock.mockReset();
  harness.state.snapshot = {
    workspaceId: 'ws',
    version: 13,
    schema: { entities: {} },
    workflows: {},
    modules: {
      'core.wms': { enabled: true, version: '0.1.0' },
      'module.asn': { enabled: true, version: '0.1.0' },
      'module.putaway': { enabled: true, version: '0.1.0' },
      'module.return': { enabled: true, version: '0.1.0' },
      'module.serial': { enabled: false, version: '0.1.0' },
      'module.warehouse': { enabled: false, version: '0.1.0' },
    },
    roles: {},
  };
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('模块页', () => {
  it('卡片写明出现在哪里，收发步骤不在这页', () => {
    render(wrap(<ModulesPage />));
    expect(screen.getByText('作业里会出现「序列号」')).toBeInTheDocument();
    expect(screen.getByText('收发时要填写每一件的号')).toBeInTheDocument();
    expect(screen.getByText('出入库单可以按原单开客退或退供')).toBeInTheDocument();
    expect(screen.getByText('库位页可以新建仓库，把库位划进去')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: '序列号' })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: '退货' })).toBeChecked();
    expect(screen.getByRole('switch', { name: '序列号' }).closest('article')?.getAttribute('data-on')).toBe('false');
    expect(screen.queryByRole('switch', { name: '预报' })).not.toBeInTheDocument();
    expect(screen.queryByText('仓储基础')).not.toBeInTheDocument();
  });

  it('打开序列号后卡片说明作业里会出现它，生效后才提交', async () => {
    harness.proposeMock.mockResolvedValue({
      proposalId: 'p-serial',
      pendingConfirm: true,
      hint: '',
      report: { summary: '启用序列号', items: [] },
    });
    harness.confirmMock.mockResolvedValue({ newVersion: 14, appliedOps: 1 });
    const user = userEvent.setup();
    render(wrap(<ModulesPage />));

    await user.click(screen.getByRole('switch', { name: '序列号' }));
    expect(harness.proposeMock).toHaveBeenCalledWith({
      patch: [{ op: 'replace', path: '/modules/module.serial/enabled', value: true }],
      note: '模块：打开序列号',
    });
    expect(screen.getByRole('switch', { name: '序列号' }).closest('article')?.getAttribute('data-on')).toBe('true');
    const bar = await screen.findByRole('region', { name: '确认这次修改' });
    expect(bar).toHaveTextContent('打开后，作业里会出现序列号');
    expect(bar).toHaveTextContent('已经做完的单据不变');

    await waitFor(() => expect(screen.getByRole('button', { name: '生效' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: '生效' }));
    expect(harness.confirmMock).toHaveBeenCalledWith({ id: 'p-serial' });
    expect(await screen.findByText(/已生效（v14）/)).toBeInTheDocument();
  });

  it('有 schema 时画出控件；没有可改的属性不出按钮', async () => {
    harness.state.snapshot = {
      ...harness.state.snapshot!,
      modules: {
        ...harness.state.snapshot!.modules,
        'example.asset': assetModule(),
        'example.tags': tagsOnlyModule(),
      },
    };
    const user = userEvent.setup();
    render(wrap(<ModulesPage />));

    const serial = screen.getByRole('switch', { name: '序列号' }).closest('article');
    expect(serial).toBeTruthy();
    expect(within(serial as HTMLElement).queryByRole('button', { name: '参数' })).not.toBeInTheDocument();
    const tags = screen.getByRole('switch', { name: 'example.tags' }).closest('article');
    expect(tags).toBeTruthy();
    expect(within(tags as HTMLElement).queryByRole('button', { name: '参数' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '参数' }));
    const dialog = await screen.findByRole('dialog', { name: 'example.asset的参数' });
    expect(within(dialog).getByRole('textbox', { name: '标题' })).toBeInTheDocument();
    expect(within(dialog).getByRole('combobox', { name: '模式' })).toBeInTheDocument();
    expect(within(dialog).getByRole('spinbutton', { name: '数量' })).toBeInTheDocument();
    expect(within(dialog).getByRole('spinbutton', { name: '比例' })).toBeInTheDocument();
    expect(within(dialog).getByRole('switch', { name: '发送通知' })).toBeInTheDocument();
    expect(within(dialog).getAllByText('这种设置要用专用页面，这里不能改。')).toHaveLength(2);
  });

  it('内置模块快照没有 manifest 时不显示参数按钮', () => {
    render(wrap(<ModulesPage />));
    expect(screen.getByRole('switch', { name: '序列号' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: '退货' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '参数' })).not.toBeInTheDocument();
  });

  it('array 属性不进补丁', async () => {
    harness.state.snapshot = {
      ...harness.state.snapshot!,
      modules: { ...harness.state.snapshot!.modules, 'example.asset': assetModule() },
    };
    harness.proposeMock.mockResolvedValue({
      proposalId: 'p-asset',
      pendingConfirm: true,
      hint: '',
      report: { summary: '改参数', items: [] },
    });
    const user = userEvent.setup();
    render(wrap(<ModulesPage />));
    await user.click(screen.getByRole('button', { name: '参数' }));
    const dialog = await screen.findByRole('dialog', { name: 'example.asset的参数' });
    const title = within(dialog).getByRole('textbox', { name: '标题' });
    await user.clear(title);
    await user.type(title, '新标题');
    await user.click(within(dialog).getByRole('button', { name: '保存' }));

    expect(harness.proposeMock).toHaveBeenCalledTimes(1);
    const patch = proposedPatch();
    expect(patch).toEqual([
      { op: 'replace', path: '/modules/example.asset/settings/title', value: '新标题' },
    ]);
    expect(patch.map((op) => op.path)).not.toContain('/modules/example.asset/settings/tags');
    expect(patch.map((op) => op.path)).not.toContain('/modules/example.asset/settings/extra');
    expect(JSON.stringify(patch)).not.toContain('unknownKey');
  });

  it('超出 minimum、maximum 的数字不进补丁', async () => {
    harness.state.snapshot = {
      ...harness.state.snapshot!,
      modules: { ...harness.state.snapshot!.modules, 'example.asset': assetModule() },
    };
    harness.proposeMock.mockResolvedValue({
      proposalId: 'p-asset',
      pendingConfirm: true,
      hint: '',
      report: { summary: '改参数', items: [] },
    });
    const user = userEvent.setup();
    render(wrap(<ModulesPage />));
    await user.click(screen.getByRole('button', { name: '参数' }));
    const dialog = await screen.findByRole('dialog', { name: 'example.asset的参数' });
    const title = within(dialog).getByRole('textbox', { name: '标题' });
    await user.clear(title);
    await user.type(title, '新标题');
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '比例' }), { target: { value: '5' } });
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '数量' }), { target: { value: '4' } });
    await user.click(within(dialog).getByRole('button', { name: '保存' }));

    expect(harness.proposeMock).toHaveBeenCalledTimes(1);
    const patch = proposedPatch();
    expect(patch).toEqual([
      { op: 'replace', path: '/modules/example.asset/settings/title', value: '新标题' },
      { op: 'replace', path: '/modules/example.asset/settings/count', value: 4 },
    ]);
    expect(patch.map((op) => op.path)).not.toContain('/modules/example.asset/settings/ratio');
    expect(JSON.stringify(patch)).not.toContain('"value":5');
  });
});

const READ: ModuleCapability[] = ['db.read'];

function assetModule() {
  return {
    enabled: true,
    version: '0.1.0',
    settings: {
      title: '旧标题',
      mode: 'fast',
      count: 3,
      ratio: 0.5,
      notify: false,
      tags: ['a'],
      extra: { keep: true },
      unknownKey: 'secret',
    },
    manifest: {
      id: 'example.asset',
      name: '示例资产',
      description: '声明式模块',
      version: '0.1.0',
      capabilities: READ,
      settings: {
        schema: {
          type: 'object' as const,
          properties: {
            title: { type: 'string' as const, description: '标题' },
            mode: { type: 'string' as const, description: '模式', enum: ['fast', 'slow'] },
            count: { type: 'integer' as const, description: '数量', minimum: 1, maximum: 10 },
            ratio: { type: 'number' as const, description: '比例', minimum: 0, maximum: 1 },
            notify: { type: 'boolean' as const, description: '发送通知' },
            tags: { type: 'array' as const, description: '标签', items: { type: 'string' as const } },
            extra: { type: 'object' as const, description: '附加' },
          },
        },
      },
    },
  };
}

function tagsOnlyModule() {
  return {
    enabled: true,
    version: '0.1.0',
    settings: { tags: ['a'] },
    manifest: {
      id: 'example.tags',
      name: '只有列表',
      description: '没有能在这张表单里改的属性',
      version: '0.1.0',
      capabilities: READ,
      settings: {
        schema: {
          type: 'object' as const,
          properties: {
            tags: { type: 'array' as const, description: '标签', items: { type: 'string' as const } },
          },
        },
      },
    },
  };
}

function proposedPatch(): { op: string; path: string; value?: unknown }[] {
  const call = harness.proposeMock.mock.calls[0]?.[0] as {
    patch: { op: string; path: string; value?: unknown }[];
    note: string;
  };
  expect(call.note).toBe('模块：修改example.asset的参数');
  return call.patch;
}
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp, ConfigProvider } from 'antd';
import type { ProfileSnapshot } from '@one/core';
import { defaultTemplate } from '../src/lib/print-template';
import PrintSettingsPage from '../src/pages/PrintSettingsPage';

/**
 * 打印设置：字段和纸张能改，预览跟着变。保存走确认，没改的种类不写入。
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
  useProfileCatalog: () => ({ data: { modules: [{ id: 'core.wms', name: '仓储基础' }] } }),
  useProposeProfile: () => ({ mutateAsync: harness.proposeMock, isPending: false }),
  useConfirmProposal: () => ({ mutateAsync: harness.confirmMock, isPending: false }),
  useRejectProposal: () => ({ mutate: harness.rejectMock, isPending: false }),
  useSkus: () => ({ data: [], isLoading: false }),
  useLocations: () => ({ data: [], isLoading: false }),
  useLpns: () => ({ data: [], isLoading: false }),
}));

function snapshot(settings: Record<string, unknown> = { numbering: {} }): ProfileSnapshot {
  return {
    workspaceId: 'ws',
    version: 3,
    schema: { entities: {} },
    workflows: {},
    modules: { 'core.wms': { enabled: true, version: '0.1.0', settings } },
    roles: {},
  };
}

const wrap = (ui: ReactNode) => (
  <ConfigProvider button={{ autoInsertSpace: false }}>
    <AntApp>{ui}</AntApp>
  </ConfigProvider>
);

beforeEach(() => {
  if (typeof document.elementFromPoint !== 'function') document.elementFromPoint = () => null;
  harness.proposeMock.mockReset();
  harness.confirmMock.mockReset();
  harness.rejectMock.mockReset();
  harness.proposeMock.mockResolvedValue({
    proposalId: 'p-print',
    report: { summary: '打印模板', items: [] },
    pendingConfirm: true,
    hint: '',
  });
  harness.state.snapshot = snapshot();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('打印设置', () => {
  it('出库单默认无效期列，去掉批次、加上单号后预览跟着变', async () => {
    const user = userEvent.setup();
    render(wrap(<PrintSettingsPage />));

    expect(screen.getByRole('heading', { name: '打印设置' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '出库单' }));

    const preview = screen.getByTestId('print-layout-preview');
    expect(within(preview).queryByRole('columnheader', { name: '效期' })).not.toBeInTheDocument();
    expect(within(preview).getByRole('columnheader', { name: '批次' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '去掉批次' }));
    expect(within(preview).queryByRole('columnheader', { name: '批次' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '加文字字段' }));
    expect(within(preview).getByText('单号：OUT-示例-1')).toBeInTheDocument();
    expect(screen.getByRole('spinbutton', { name: '横坐标' })).toBeInTheDocument();

    await user.keyboard('{Control>}z{/Control}');
    expect(within(preview).queryByText('单号：OUT-示例-1')).not.toBeInTheDocument();
  });

  it('点中纸上的文字后能改位置，双击可以直接改字', async () => {
    const user = userEvent.setup();
    render(wrap(<PrintSettingsPage />));
    const preview = screen.getByTestId('print-layout-preview');
    await user.click(within(preview).getByText('入库单 IN-示例-1'));
    expect(screen.getByRole('spinbutton', { name: '横坐标' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '靠左' })).toBeInTheDocument();

    await user.dblClick(within(preview).getByText('入库单 IN-示例-1'));
    expect(screen.getByRole('textbox', { name: '纸上文字' })).toHaveValue('{title}');
  });

  it('商品标签改纸张后保存，只提交改过的种类', async () => {
    const user = userEvent.setup();
    render(wrap(<PrintSettingsPage />));

    await user.click(screen.getByRole('button', { name: '商品标签' }));
    await user.click(screen.getByRole('combobox', { name: '纸张' }));
    await user.click(await screen.findByText('40 × 25 mm'));

    expect(screen.getByRole('spinbutton', { name: '纸张宽度' })).toHaveValue('40');
    expect(screen.getByRole('spinbutton', { name: '纸张高度' })).toHaveValue('25');

    await user.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(harness.proposeMock).toHaveBeenCalledTimes(1));
    const call = harness.proposeMock.mock.calls[0]?.[0] as {
      patch: { op: string; path: string; value: Record<string, { paper: { widthMm: number; heightMm: number } }> }[];
      note: string;
    };
    expect(call.note).toContain('商品标签');
    expect(call.patch[0]).toMatchObject({ op: 'add', path: '/modules/core.wms/settings/printTemplates' });
    expect(call.patch[0]?.value['label.sku']?.paper).toMatchObject({ widthMm: 40, heightMm: 25 });
    expect(call.patch[0]?.value['order.in']).toBeUndefined();
    expect(await screen.findByRole('region', { name: '确认这次修改' })).toBeInTheDocument();
  });

  it('已经保存的标签尺寸会回到编辑器里', async () => {
    const user = userEvent.setup();
    const label = defaultTemplate('label.sku');
    label.paper = { widthMm: 40, heightMm: 25, marginMm: 1 };
    harness.state.snapshot = snapshot({ printTemplates: { 'label.sku': label } });
    render(wrap(<PrintSettingsPage />));
    await user.click(screen.getByRole('button', { name: '商品标签' }));
    expect(screen.getByRole('spinbutton', { name: '纸张宽度' })).toHaveValue('40');
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp, ConfigProvider } from 'antd';
import type { ProfileSnapshot } from '@one/core';
import { NUMBERING_PLACES, readNumbering, sampleNumber } from '@one/wms/numbering';
import { ZONE_KINDS } from '@one/wms/zone-kinds';
import type { ProfileCatalog } from '../src/api/profile-api';
import RulesPage from '../src/pages/RulesPage';

/**
 * 规则页：整仓出库规则。确认后才写入。
 */

const harness = vi.hoisted(() => {
  const proposeMock = vi.fn();
  const confirmMock = vi.fn();
  const rejectMock = vi.fn();
  const state: { snapshot: ProfileSnapshot | null; catalog: ProfileCatalog | null } = {
    snapshot: null,
    catalog: null,
  };
  return { proposeMock, confirmMock, rejectMock, state };
});

vi.mock('../src/api/hooks', () => ({
  useProfileSnapshot: () => ({ isLoading: false, isError: false, data: harness.state.snapshot }),
  useProfileCatalog: () => ({ data: harness.state.catalog ?? undefined }),
  useProposeProfile: () => ({ mutateAsync: harness.proposeMock, isPending: false }),
  useConfirmProposal: () => ({ mutateAsync: harness.confirmMock, isPending: false }),
  useRejectProposal: () => ({ mutate: harness.rejectMock, isPending: false }),
}));

function snapshot(): ProfileSnapshot {
  return {
    workspaceId: 'ws',
    version: 13,
    schema: { entities: {} },
    workflows: {},
    modules: {
      'core.wms': { enabled: true, version: '0.1.0' },
    },
    roles: {},
  };
}

const catalog: ProfileCatalog = {
  modules: [
    {
      id: 'core.wms',
      name: '仓储基础',
      description: '仓储管理核心领域。',
      system: true,
      contributions: [],
    },
  ],
};

const wrap = (ui: ReactNode) => (
  <ConfigProvider button={{ autoInsertSpace: false }}>
    <AntApp>{ui}</AntApp>
  </ConfigProvider>
);

async function applyReady() {
  await waitFor(() => expect(screen.getByRole('button', { name: '生效' })).toBeEnabled());
}

beforeEach(() => {
  harness.proposeMock.mockReset();
  harness.confirmMock.mockReset();
  harness.rejectMock.mockReset();
  harness.state.snapshot = snapshot();
  harness.state.catalog = catalog;
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('规则页', () => {
  it('出库规则整仓一套，缺省是严格桶并且可以换', () => {
    render(wrap(<RulesPage />));
    expect(screen.getByRole('heading', { name: '规则' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '出库规则' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '库区分类' })).not.toBeInTheDocument();
    expect(screen.getByText(/别的批次不会被自动拿走/)).toBeInTheDocument();
    expect(screen.getByText(/没写效期的不算过期/)).toBeInTheDocument();
    expect(screen.getByText(/只有明细里填了批次才看这条/)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /严格桶/ })).toBeChecked();
    expect(screen.getByRole('switch', { name: '过期批次不能出' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: /指定批次可以换/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /指定库位可以换/ })).toBeChecked();
  });

  it('批次怎么扣改的是仓库设置，确认后才提交', async () => {
    harness.proposeMock.mockResolvedValue({
      proposalId: 'p-rule',
      pendingConfirm: true,
      hint: '',
      report: { summary: '共 1 项变更', items: [] },
    });
    harness.confirmMock.mockResolvedValue({ newVersion: 15, appliedOps: 1 });
    const user = userEvent.setup();
    render(wrap(<RulesPage />));

    await user.click(screen.getByRole('radio', { name: /先进先出/ }));
    expect(harness.proposeMock).toHaveBeenCalledWith({
      patch: [{ op: 'replace', path: '/modules/core.wms/settings/defaultAllocation', value: 'fifo' }],
      note: '规则：出库改为先进先出',
    });
    const dialog = await screen.findByRole('dialog', { name: '请确认这次修改' });
    expect(screen.queryByRole('region', { name: '确认这次修改' })).not.toBeInTheDocument();
    expect(dialog).toHaveTextContent('批次怎么扣改为先进先出');
    expect(dialog).toHaveTextContent('已经开出的单还是原来的批次');
    expect(screen.getByRole('radio', { name: /先进先出/, hidden: true })).toBeChecked();
    expect(screen.getByRole('switch', { name: '过期批次不能出', hidden: true })).toBeDisabled();

    await applyReady();
    await user.click(screen.getByRole('button', { name: '生效' }));
    expect(harness.confirmMock).toHaveBeenCalledWith({ id: 'p-rule' });
    expect(await screen.findByText(/已生效（v15）/)).toBeInTheDocument();
  });

  it('过期批次开关提议 blockExpiredOutbound', async () => {
    harness.proposeMock.mockResolvedValue({
      proposalId: 'p-exp',
      pendingConfirm: true,
      hint: '',
      report: { summary: '共 1 项变更', items: [] },
    });
    const user = userEvent.setup();
    render(wrap(<RulesPage />));

    await user.click(screen.getByRole('switch', { name: '过期批次不能出' }));
    expect(harness.proposeMock).toHaveBeenCalledWith({
      patch: [{ op: 'replace', path: '/modules/core.wms/settings/blockExpiredOutbound', value: true }],
      note: '规则：打开过期批次拦截',
    });
    expect(await screen.findByRole('dialog', { name: '请确认这次修改' })).toHaveTextContent('打开过期拦截');
    expect(screen.getByRole('switch', { name: '过期批次不能出', hidden: true })).toBeChecked();
  });

  it('指定批次能不能换也是仓库设置', async () => {
    harness.proposeMock.mockResolvedValue({
      proposalId: 'p-lock',
      pendingConfirm: true,
      hint: '',
      report: { summary: '共 1 项变更', items: [] },
    });
    const user = userEvent.setup();
    render(wrap(<RulesPage />));

    await user.click(screen.getByRole('radio', { name: /指定批次不能换/ }));
    expect(harness.proposeMock).toHaveBeenCalledWith({
      patch: [{ op: 'replace', path: '/modules/core.wms/settings/specifiedBatchConstraint', value: 'lock' }],
      note: '规则：指定批次改为不能换',
    });
    expect(await screen.findByRole('dialog', { name: '请确认这次修改' })).toHaveTextContent('写了批次的行改为不能换');
  });

  it('编号规则整对象提交，还没有 numbering 键时用 add', async () => {
    harness.state.snapshot = {
      ...snapshot(),
      modules: { 'core.wms': { enabled: true, version: '0.1.0', settings: {} } },
    };
    harness.proposeMock.mockResolvedValue({
      proposalId: 'p-num',
      pendingConfirm: true,
      hint: '',
      report: { summary: '共 1 项变更', items: [] },
    });
    const user = userEvent.setup();
    render(wrap(<RulesPage />));

    const input = screen.getByRole('textbox', { name: '入库单编号模板' });
    await user.clear(input);
    // user-event 里 {{ 才是一个 {，后面的 } 不用再转义。
    await user.type(input, 'IN-{{yyyy}-{{seq:3}');
    const sample = sampleNumber('IN-{yyyy}-{seq:3}');
    if (!sample.ok) throw new Error(sample.error);
    expect(await screen.findByText(new RegExp(sample.sample))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '提交编号规则' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: '提交编号规则' }));
    const base = readNumbering({});
    const value = Object.fromEntries(
      NUMBERING_PLACES.map((place) => [
        place.id,
        place.id === 'order.in' ? 'IN-{yyyy}-{seq:3}' : base.byId[place.id].pattern,
      ]),
    );
    expect(harness.proposeMock).toHaveBeenCalledWith({
      patch: [{ op: 'add', path: '/modules/core.wms/settings/numbering', value }],
      note: '规则：编号 入库单',
    });
    expect(await screen.findByRole('dialog', { name: '请确认这次修改' })).toHaveTextContent('入库单改为 IN-{yyyy}-{seq:3}');
    expect(screen.getByRole('radio', { name: /严格桶/, hidden: true })).toBeDisabled();
  });

  it('编号模板不合法时不能提交', async () => {
    const user = userEvent.setup();
    render(wrap(<RulesPage />));
    const input = screen.getByRole('textbox', { name: '商品编号模板' });
    await user.clear(input);
    await user.type(input, 'NOSEQ');
    expect(screen.getByText(/必须有且只有一个/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '提交编号规则' })).toBeDisabled();
  });

  it('库区打开时可以勾选启用的分类，还没有键时用 add', async () => {
    harness.state.snapshot = {
      ...snapshot(),
      modules: {
        'core.wms': { enabled: true, version: '0.1.0', settings: {} },
        'module.zone': { enabled: true, version: '0.1.0', settings: {} },
      },
    };
    harness.proposeMock.mockResolvedValue({
      proposalId: 'p-zone',
      pendingConfirm: true,
      hint: '',
      report: { summary: '共 1 项变更', items: [] },
    });
    const user = userEvent.setup();
    render(wrap(<RulesPage />));

    expect(screen.getByRole('heading', { name: '库区分类' })).toBeInTheDocument();
    expect(screen.getByText(/没勾过时，八种都启用/)).toBeInTheDocument();
    for (const kind of ZONE_KINDS) {
      expect(screen.getByRole('checkbox', { name: new RegExp(kind.label) })).toBeChecked();
    }

    await user.click(screen.getByRole('checkbox', { name: /收货区/ }));
    expect(harness.proposeMock).toHaveBeenCalledWith({
      patch: [
        {
          op: 'add',
          path: '/modules/module.zone/settings/enabledKinds',
          value: ZONE_KINDS.map((kind) => kind.id).filter((id) => id !== 'receiving'),
        },
      ],
      note: '规则：关掉收货区',
    });
    const dialog = await screen.findByRole('dialog', { name: '请确认这次修改' });
    expect(dialog).toHaveTextContent('关掉收货区。之后不能新建收货区，原来的收货区不再限制作业');
    expect(dialog).toHaveTextContent('已经建好的库区还在');
    expect(screen.getByRole('checkbox', { name: /收货区/, hidden: true })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: /严格桶/, hidden: true })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: '入库单编号模板', hidden: true })).toBeDisabled();
  });

  it('库区分类已经存过时用 replace', async () => {
    harness.state.snapshot = {
      ...snapshot(),
      modules: {
        'core.wms': { enabled: true, version: '0.1.0' },
        'module.zone': {
          enabled: true,
          version: '0.1.0',
          settings: { enabledKinds: ['picking'] },
        },
      },
    };
    harness.proposeMock.mockResolvedValue({
      proposalId: 'p-zone-on',
      pendingConfirm: true,
      hint: '',
      report: { summary: '共 1 项变更', items: [] },
    });
    const user = userEvent.setup();
    render(wrap(<RulesPage />));

    expect(screen.getByRole('checkbox', { name: /拣货区/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /存货区/ })).not.toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: /存货区/ }));
    expect(harness.proposeMock).toHaveBeenCalledWith({
      patch: [
        {
          op: 'replace',
          path: '/modules/module.zone/settings/enabledKinds',
          value: ['storage', 'picking'],
        },
      ],
      note: '规则：打开存货区',
    });
    expect(await screen.findByRole('dialog', { name: '请确认这次修改' })).toHaveTextContent(
      '打开存货区。之后可以新建存货区',
    );
  });

  it('出库规则还在确认时不能再提交编号', async () => {
    harness.proposeMock.mockResolvedValue({
      proposalId: 'p-rule',
      pendingConfirm: true,
      hint: '',
      report: { summary: '共 1 项变更', items: [] },
    });
    const user = userEvent.setup();
    render(wrap(<RulesPage />));
    const input = screen.getByRole('textbox', { name: '商品编号模板' });
    await user.clear(input);
    await user.type(input, 'ITEM-{{seq:3}');
    expect(screen.getByRole('button', { name: '提交编号规则' })).toBeEnabled();
    await user.click(screen.getByRole('radio', { name: /先进先出/ }));
    expect(screen.getByRole('button', { name: '提交编号规则', hidden: true })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: '商品编号模板', hidden: true })).toBeDisabled();
  });
});

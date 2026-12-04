import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp, ConfigProvider } from 'antd';
import { AppNavProvider, useAppNav } from '../src/app-nav';
import { ApiError } from '../src/api/client';
import TemplatesPage from '../src/pages/TemplatesPage';

/**
 * 模板市场：局域网直接列出本机模板；平台没登录才去设置。
 * 查看后先确认模块，再生效并建仓。
 */

let mode: 'lan' | 'platform' = 'lan';
let token: string | null = null;
let role: string | null = 'admin';

const proposeMock = vi.fn();
const confirmMock = vi.fn();
const rejectMock = vi.fn();
const createWarehouse = vi.fn();
const createZone = vi.fn();
const createLocation = vi.fn();

const modules: Record<string, { enabled: boolean; settings?: Record<string, unknown> }> = {
  'core.wms': { enabled: true },
  'module.warehouse': { enabled: false },
  'module.zone': { enabled: true, settings: { enabledKinds: ['receiving', 'shipping'] } },
  'module.putaway': { enabled: true },
  'module.picking': { enabled: true },
  'module.wave': { enabled: true },
  'module.pack': { enabled: true },
  'module.carrier': { enabled: true, settings: { requireCarrierOnShip: true } },
};

const template = {
  id: 'ecommerce',
  name: '标准电商仓',
  summary: '快递出库。收货后上架，出库先组波再拣货。',
  version: '1.0.0',
  document: {
    schema: 'one.warehouse-template',
    schemaVersion: 1,
    apply: { modules: 'exact', warehouse: 'create' },
    modules: {
      'core.wms': { enabled: true },
      'module.warehouse': { enabled: true },
      'module.zone': { enabled: true, settings: { enabledKinds: ['receiving', 'shipping'] } },
      'module.putaway': { enabled: true },
      'module.wave': { enabled: true },
      'module.picking': { enabled: true },
      'module.pack': { enabled: true },
      'module.carrier': { enabled: true, settings: { requireCarrierOnShip: true } },
    },
    warehouse: {
      warehouseCode: 'EC',
      name: '电商仓',
      zones: [{ zoneCode: 'RECV', name: '收货区', kind: 'receiving', warehouseCode: 'EC' }],
      locations: [{ locationCode: 'RECV-01', name: '收货位', zoneCode: 'RECV', warehouseCode: 'EC' }],
    },
  },
};

vi.mock('../src/api/hooks', () => ({
  useConnection: () => ({
    data: { mode, platformBaseUrl: mode === 'platform' ? 'http://platform.test/onewms' : '', persisted: true },
    isLoading: false,
    isError: false,
  }),
  usePlatformToken: () => token,
  usePlatformMe: () => ({
    data: token
      ? {
          user: { id: 'u', email: 'a@b.c', displayName: '货主' },
          workspace: role ? { id: 'w', name: '一号仓', role } : null,
          memberships: [],
        }
      : undefined,
    isLoading: false,
    isFetching: false,
    isError: false,
  }),
  useProfileSnapshot: () => ({ data: { modules }, isLoading: false, isError: false }),
  useProfileCatalog: () => ({ data: { modules: [{ id: 'module.warehouse', name: '多仓' }] } }),
  useTemplates: () => ({
    data: {
      templates: [
        {
          id: template.id,
          name: template.name,
          summary: template.summary,
          version: template.version,
          modules: ['module.warehouse', 'module.wave'],
        },
      ],
    },
    isLoading: false,
    isError: false,
    error: null,
  }),
  useTemplate: (id: string | null) => ({
    data: id === template.id ? { template } : undefined,
    isLoading: false,
    isError: false,
    error: null,
  }),
  useTemplateOccupancy: () => ({
    data: { warehouseCodes: [], zoneCodes: [], locationCodes: [] },
    isLoading: false,
    isFetching: false,
    isSuccess: true,
    isError: false,
  }),
  useProposeProfile: () => ({ mutateAsync: proposeMock, isPending: false }),
  useConfirmProposal: () => ({ mutateAsync: confirmMock, isPending: false }),
  useRejectProposal: () => ({ mutate: rejectMock, isPending: false }),
}));

vi.mock('../src/api/client', () => ({
  api: {
    createWarehouse: (...args: unknown[]) => createWarehouse(...args),
    createZone: (...args: unknown[]) => createZone(...args),
    createLocation: (...args: unknown[]) => createLocation(...args),
  },
  ApiError: class ApiError extends Error {
    constructor(
      readonly code: string,
      message: string,
      readonly status: number,
    ) {
      super(message);
    }
  },
}));

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  mode = 'lan';
  token = null;
  role = 'admin';
  modules['module.warehouse'].enabled = false;
  proposeMock.mockReset();
  confirmMock.mockReset();
  rejectMock.mockReset();
  createWarehouse.mockReset();
  createZone.mockReset();
  createLocation.mockReset();
});

function Probe() {
  const { page } = useAppNav();
  return <div data-testid="page">{page}</div>;
}

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ConfigProvider button={{ autoInsertSpace: false }}>
        <AntApp>
          <AppNavProvider>
            <TemplatesPage />
            <Probe />
          </AppNavProvider>
        </AntApp>
      </ConfigProvider>
    </QueryClientProvider>,
  );
}

describe('模板市场页', () => {
  it('局域网直接列出模板，可以应用到本仓', async () => {
    const user = userEvent.setup();
    renderPage();
    expect(screen.queryByText('模板市场在平台上')).not.toBeInTheDocument();
    expect(screen.getByText('标准电商仓')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '查看标准电商仓' }));
    expect(screen.getByRole('button', { name: '应用到本仓' })).toBeInTheDocument();
    expect(screen.queryByText('请选择工作区后再应用')).not.toBeInTheDocument();
  });

  it('平台还没登录时去设置', async () => {
    mode = 'platform';
    token = null;
    const user = userEvent.setup();
    renderPage();
    expect(screen.getByText('还没登录平台')).toBeInTheDocument();
    expect(screen.queryByText('标准电商仓')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '去设置' }));
    expect(screen.getByTestId('page').textContent).toBe('settings');
  });

  it('查看后确认模块，再生效并建仓', async () => {
    mode = 'platform';
    token = 'tok';
    proposeMock.mockResolvedValue({
      proposalId: 'p1',
      report: { summary: '打开多仓', items: [] },
      pendingConfirm: true,
      hint: '',
    });
    confirmMock.mockResolvedValue({ newVersion: 4, appliedOps: 1 });
    createWarehouse.mockResolvedValue({ warehouseCode: 'EC' });
    createZone.mockResolvedValue({ zoneCode: 'RECV' });
    createLocation.mockResolvedValue({ locationCode: 'RECV-01' });
    const user = userEvent.setup();
    renderPage();

    expect(screen.getByText('标准电商仓')).toBeInTheDocument();
    expect(screen.getByText(/快递出库/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '查看标准电商仓' }));
    expect(screen.getByText('将打开多仓。')).toBeInTheDocument();
    expect(screen.getByText('仓库 电商仓（EC）')).toBeInTheDocument();
    expect(screen.getByText('模板里没有的模块会关掉。')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '应用到本仓' }));
    expect(proposeMock).toHaveBeenCalledWith(
      expect.objectContaining({
        note: '模板市场：应用标准电商仓',
        patch: [expect.objectContaining({ path: '/modules/module.warehouse/enabled', value: true })],
      }),
    );
    expect(createWarehouse).not.toHaveBeenCalled();

    await user.click(await screen.findByRole('button', { name: '生效' }));
    expect(confirmMock).toHaveBeenCalledWith({ id: 'p1' });
    expect(createWarehouse).toHaveBeenCalledWith({ warehouseCode: 'EC', name: '电商仓' });
    expect(createZone).toHaveBeenCalledWith({
      zoneCode: 'RECV',
      name: '收货区',
      kind: 'receiving',
      warehouseCode: 'EC',
    });
    expect(createLocation).toHaveBeenCalledWith({
      locationCode: 'RECV-01',
      name: '收货位',
      zoneCode: 'RECV',
      warehouseCode: 'EC',
    });
    expect(await screen.findByText('已按「标准电商仓」对齐配置，并建好电商仓')).toBeInTheDocument();
  });

  it('只读账号能看不能应用', async () => {
    mode = 'platform';
    token = 'tok';
    role = 'viewer';
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: '查看标准电商仓' }));
    expect(screen.getByText('只读账号只能查看模板')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '应用到本仓' })).not.toBeInTheDocument();
  });

  it('仓库编码已经有了就跳过，继续建库区和库位', async () => {
    mode = 'platform';
    token = 'tok';
    modules['module.warehouse'].enabled = true;
    createWarehouse.mockRejectedValue(new ApiError('WMS_WAREHOUSE_EXISTS', '仓库编码已存在: EC', 409));
    createZone.mockResolvedValue({ zoneCode: 'RECV' });
    createLocation.mockResolvedValue({ locationCode: 'RECV-01' });
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: '查看标准电商仓' }));
    await user.click(screen.getByRole('button', { name: '新建这套仓库' }));
    expect(createZone).toHaveBeenCalled();
    expect(createLocation).toHaveBeenCalled();
    expect(proposeMock).not.toHaveBeenCalled();
    expect(await screen.findByText('已按「标准电商仓」建好电商仓')).toBeInTheDocument();
  });
});

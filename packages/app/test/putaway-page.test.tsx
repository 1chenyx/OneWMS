import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp, ConfigProvider } from 'antd';
import PutawayPage from '../src/pages/PutawayPage';
import { AppNavProvider } from '../src/app-nav';

/**
 * 上架页只列出已收货的入库单，上架动作在这一页。
 */

const orders = [
  {
    id: 'o-wait',
    orderNo: 'IN-WAIT',
    direction: 'in' as const,
    state: 'received',
    note: null,
    partnerName: null,
    partnerCode: null,
    createdAt: '2026-11-11T08:00:00.000Z',
    updatedAt: '2026-11-11T08:00:00.000Z',
    lines: [{ skuCode: 'A-1', name: '螺丝', quantity: 4, locationCode: 'STAGE', batchNo: 'DEFAULT' }],
  },
  {
    id: 'o-new',
    orderNo: 'IN-NEW',
    direction: 'in' as const,
    state: 'created',
    note: null,
    partnerName: null,
    partnerCode: null,
    createdAt: '2026-11-11T08:00:00.000Z',
    updatedAt: '2026-11-11T08:00:00.000Z',
    lines: [{ skuCode: 'A-1', name: '螺丝', quantity: 1 }],
  },
];

let putawayEnabled = true;
let directed = false;
const putawayMock = vi.fn();

vi.mock('../src/api/hooks', () => ({
  useProfileSnapshot: () => ({
    isLoading: false,
    data: {
      modules: {
        'module.putaway': {
          enabled: putawayEnabled,
          version: '0.1.0',
          settings: directed ? { directed: true } : {},
        },
      },
    },
  }),
  useOrders: () => ({ isLoading: false, data: orders }),
  usePutawayOrder: () => ({ mutateAsync: putawayMock, isPending: false }),
  usePutawayPlan: () => ({
    isLoading: false,
    isError: false,
    error: null,
    data: directed
      ? {
          orderNo: 'IN-WAIT',
          directed: true,
          suggestions: [
            {
              skuCode: 'A-1',
              fromLocationCode: 'STAGE',
              batchNo: 'DEFAULT',
              toLocationCode: 'A-01',
              quantity: 4,
              rule: 'fixed',
            },
          ],
        }
      : { orderNo: 'IN-WAIT', directed: false, suggestions: [] },
  }),
  useLocations: () => ({
    isLoading: false,
    data: [{ locationCode: 'A-01', name: '一号架', capacity: 20 }],
  }),
  useInventoryBuckets: () => ({ isLoading: false, data: [] }),
}));

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  putawayEnabled = true;
  directed = false;
  putawayMock.mockReset();
});

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ConfigProvider button={{ autoInsertSpace: false }}>
        <AntApp>
          <AppNavProvider>
            <PutawayPage />
          </AppNavProvider>
        </AntApp>
      </ConfigProvider>
    </QueryClientProvider>,
  );
}

describe('上架页', () => {
  it('只列出已收货的入库单，点上架打开归位', async () => {
    const user = userEvent.setup();
    renderPage();
    expect(screen.getByText('IN-WAIT')).toBeInTheDocument();
    expect(screen.queryByText('IN-NEW')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /上架$/ }));
    expect(await screen.findByRole('heading', { name: '上架 IN-WAIT' })).toBeInTheDocument();
    expect(screen.getByText('STAGE')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '确认上架' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /再分一个库位$/ }));
    expect(screen.getAllByLabelText('上架数量').length).toBeGreaterThan(1);
  });

  it('上架关掉后仍提示已经收货的单可以在这里做完', () => {
    putawayEnabled = false;
    renderPage();
    expect(screen.getByText(/上架已关闭/)).toBeInTheDocument();
    expect(screen.getByText('IN-WAIT')).toBeInTheDocument();
  });

  it('定向上架只显示系统建议，确认时不带手工目标', async () => {
    directed = true;
    putawayMock.mockResolvedValue({ movedLines: [{ skuCode: 'A-1' }] });
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: /上架$/ }));
    expect(await screen.findByText(/上到 A-01，4（固定库位）/)).toBeInTheDocument();
    expect(screen.queryByLabelText('目标库位')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /再分一个库位$/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '确认上架' }));
    await waitFor(() => expect(putawayMock).toHaveBeenCalledWith({ orderNo: 'IN-WAIT' }));
  });
});

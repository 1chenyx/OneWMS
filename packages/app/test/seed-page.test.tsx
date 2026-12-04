import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp, ConfigProvider } from 'antd';
import { AppNavProvider, useAppNav } from '../src/app-nav';
import type { BatchDetail, BatchSummary, Order } from '../src/api/client';
import SeedPage from '../src/pages/SeedPage';

/**
 * 分播页把已创建或已释放的出库单按勾选顺序分到格口，再整批生成拣货单。
 */

const createMock = vi.fn();
const pickMock = vi.fn();
const cancelMock = vi.fn();

let seedOn = true;
let pickingOn = true;

function order(orderNo: string, state: string): Order {
  return {
    id: orderNo,
    orderNo,
    direction: 'out',
    state,
    partnerName: '华北客户',
    partnerCode: 'CUS-1',
    note: null,
    createdAt: '2026-11-15T08:00:00.000Z',
    updatedAt: '2026-11-15T09:00:00.000Z',
    lines: [{ skuCode: 'A-1', name: '螺丝', quantity: 4, locationCode: 'A-01' }],
  };
}

const orders: Order[] = [
  order('OUT-1', 'created'),
  order('OUT-2', 'created'),
  order('OUT-TAKEN', 'created'),
  order('OUT-SHIP', 'shipped'),
  order('OUT-REL', 'released'),
  order('OUT-WAIT', 'pending_release'),
];

const batches: BatchSummary[] = [
  {
    id: 'b-old',
    batchNo: 'SD-OLD',
    state: 'open',
    note: null,
    pickingNo: null,
    orderNos: ['OUT-TAKEN'],
    binCount: 1,
    createdAt: '2026-11-15T08:00:00.000Z',
    updatedAt: '2026-11-15T08:30:00.000Z',
  },
];

const detail: BatchDetail = {
  id: 'b-old',
  batchNo: 'SD-OLD',
  state: 'open',
  note: null,
  pickingNo: null,
  createdAt: '2026-11-15T08:00:00.000Z',
  updatedAt: '2026-11-15T08:30:00.000Z',
  orders: [{ orderId: 'OUT-TAKEN', orderNo: 'OUT-TAKEN', state: 'batched', partnerName: '华北客户', binNo: 1 }],
  walk: [
    {
      locationCode: 'A-01',
      skuCode: 'A-1',
      skuName: '螺丝',
      unit: null,
      batchNo: 'DEFAULT',
      quantity: 4,
      orders: [{ orderNo: 'OUT-TAKEN', binNo: 1, quantity: 4 }],
    },
  ],
};

vi.mock('../src/api/hooks', () => ({
  useProfileSnapshot: () => ({
    isLoading: false,
    data: {
      modules: {
        'module.batchpick': { enabled: seedOn },
        'module.picking': { enabled: pickingOn },
        'module.release': { enabled: false },
      },
    },
  }),
  useOrders: () => ({ isLoading: false, data: orders }),
  useBatches: () => ({ isLoading: false, data: batches }),
  useBatch: (batchNo: string | null) => ({
    isLoading: false,
    data: batchNo === 'SD-OLD' ? detail : undefined,
  }),
  useCreateBatch: () => ({ mutateAsync: createMock, isPending: false }),
  usePickBatch: () => ({ mutateAsync: pickMock, isPending: false }),
  useCancelBatch: () => ({ mutateAsync: cancelMock, isPending: false }),
}));

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  createMock.mockReset();
  pickMock.mockReset();
  cancelMock.mockReset();
  seedOn = true;
  pickingOn = true;
});

function PageMark() {
  const { page } = useAppNav();
  return <div data-testid="page">{page}</div>;
}

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ConfigProvider button={{ autoInsertSpace: false }}>
        <AntApp>
          <AppNavProvider>
            <PageMark />
            <SeedPage />
          </AppNavProvider>
        </AntApp>
      </ConfigProvider>
    </QueryClientProvider>,
  );
}

describe('分播页', () => {
  it('待分播留下已创建和已释放、还没进批次的单，勾上后按顺序组成一批', async () => {
    createMock.mockResolvedValue({ batchNo: 'SD-NEW', orderNos: ['OUT-1', 'OUT-2'] });
    const user = userEvent.setup();
    renderPage();
    expect(screen.getByRole('button', { name: '组成分播' })).toBeDisabled();
    expect(screen.queryByText('OUT-SHIP')).not.toBeInTheDocument();
    expect(screen.queryByText('OUT-WAIT')).not.toBeInTheDocument();
    expect(screen.getByText('OUT-REL')).toBeInTheDocument();
    const boxes = screen.getAllByRole('checkbox');
    await user.click(boxes[1]!);
    await user.click(boxes[2]!);
    await user.click(screen.getByRole('button', { name: '组成分播（2）' }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith({ orderNos: ['OUT-1', 'OUT-2'] }));
    expect(await screen.findByText(/已组成分播 SD-NEW/)).toBeInTheDocument();
  });

  it('点开批次看到格口，确认后开始分播并去拣货单', async () => {
    const user = userEvent.setup();
    pickMock.mockResolvedValue({ pickingNo: 'PK-1' });
    renderPage();
    await user.click(screen.getByText('SD-OLD'));
    expect(await screen.findByText('格口 1 OUT-TAKEN 4')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '开始分播' }));
    await user.click(await screen.findByRole('button', { name: 'OK' }));
    await waitFor(() => expect(pickMock).toHaveBeenCalledWith('SD-OLD'));
    expect(screen.getByTestId('page')).toHaveTextContent('pickings');
  });

  it('分播关掉后不能再组', async () => {
    seedOn = false;
    renderPage();
    expect(screen.getByText(/分播已关闭/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '组成分播' })).toBeDisabled();
  });
});

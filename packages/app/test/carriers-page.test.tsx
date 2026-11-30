import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp, ConfigProvider } from 'antd';
import CarriersPage from '../src/pages/CarriersPage';
import type { Carrier, Shipment } from '../src/api/client';

/**
 * 承运商页：档案、只登记、发货登记和轨迹。
 * 模块关掉后不再给登记入口。
 */

const createMock = vi.fn();
const assignMock = vi.fn();
const shipMock = vi.fn();
const trackMock = vi.fn();

let enabled = true;

const carriers: Carrier[] = [
  {
    carrierCode: 'SF',
    name: '顺丰',
    serviceType: 'express',
    serviceLabel: '快递',
    settlement: '月结',
    contact: null,
    phone: null,
    note: null,
  },
];

const shipments: Shipment[] = [
  {
    orderNo: 'OUT-1',
    carrierCode: 'SF',
    carrierName: '顺丰',
    waybillNo: 'WB-1',
    packageCount: 1,
    grossWeight: null,
    tracks: [{ node: 'picked_up', label: '揽收', note: '网点', at: '2026-11-15T08:00:00.000Z' }],
  },
];

vi.mock('../src/api/hooks', () => ({
  useProfileSnapshot: () => ({ data: { modules: { 'module.carrier': { enabled } } } }),
  useCarriers: () => ({ data: enabled ? carriers : undefined, isLoading: false }),
  useShipments: () => ({ data: enabled ? shipments : undefined, isLoading: false }),
  useCreateCarrier: () => ({ mutateAsync: createMock, isPending: false }),
  useUpdateCarrier: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useAssignShipment: () => ({ mutateAsync: assignMock, isPending: false }),
  useShipShipment: () => ({ mutateAsync: shipMock, isPending: false }),
  useTrackShipment: () => ({ mutateAsync: trackMock, isPending: false }),
}));

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  enabled = true;
  createMock.mockReset();
  assignMock.mockReset();
  shipMock.mockReset();
  trackMock.mockReset();
});

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ConfigProvider button={{ autoInsertSpace: false }}>
        <AntApp>
          <CarriersPage />
        </AntApp>
      </ConfigProvider>
    </QueryClientProvider>,
  );
}

describe('承运商页', () => {
  it('列出档案和运单，登记不走发货', async () => {
    assignMock.mockResolvedValue({});
    const user = userEvent.setup();
    renderPage();
    expect(screen.getAllByText('顺丰').length).toBeGreaterThan(0);
    expect(screen.getByText('OUT-1')).toBeInTheDocument();
    expect(screen.getByText('WB-1')).toBeInTheDocument();
    expect(screen.getByText(/揽收 网点/)).toBeInTheDocument();

    await user.type(screen.getByRole('textbox', { name: '出库单号' }), 'OUT-2');
    await user.click(screen.getByRole('button', { name: '登记运单' }));
    expect(await screen.findByText('至少填承运商、运单号、件数或毛重')).toBeInTheDocument();
    expect(assignMock).not.toHaveBeenCalled();

    await user.type(screen.getByRole('textbox', { name: '运单号' }), 'WB-2');
    await user.click(screen.getByRole('button', { name: '登记运单' }));
    expect(assignMock).toHaveBeenCalledWith({ orderNo: 'OUT-2', waybillNo: 'WB-2' });
    expect(shipMock).not.toHaveBeenCalled();
  });

  it('关掉后不再登记', () => {
    enabled = false;
    renderPage();
    expect(screen.getByText(/承运商已关闭/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '建档' })).not.toBeInTheDocument();
    expect(screen.queryByText('OUT-1')).not.toBeInTheDocument();
  });
});

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp, ConfigProvider } from 'antd';
import PickScenario from '../src/components/scenario/PickScenario';
import { ApiError } from '../src/api/client';

/**
 * 现场拣选：应拣量刚好是整托时，扫库位后扫托盘号，不再录件数。
 */

const { pickLine, lpnStock } = vi.hoisted(() => ({
  pickLine: vi.fn(async () => ({
    pickingNo: 'PK-1',
    lineId: 'pl-1',
    pickedQty: 10,
    remainingToPick: 0,
    lpnCodes: ['P-1'],
  })),
  lpnStock: vi.fn(async (code: string) => {
    if (code.toLowerCase() === 'p-2') {
      return {
        lpnCode: 'P-2',
        locationCode: 'A-01',
        lines: [{ skuCode: 'A-1', batchNo: 'DEFAULT', quantity: 10 }],
      };
    }
    throw new ApiError('WMS_LPN_NOT_FOUND', `托盘不存在：${code}`, 404);
  }),
}));

vi.mock('../src/api/client', async () => {
  const actual = await vi.importActual<typeof import('../src/api/client')>('../src/api/client');
  return { ...actual, api: { ...actual.api, lpnStock } };
});

const picking = {
  id: 'pk-1',
  pickingNo: 'PK-1',
  state: 'created',
  note: null,
  createdAt: '2026-11-30T08:00:00.000Z',
  updatedAt: '2026-11-30T08:00:00.000Z',
  lines: [
    {
      id: 'pl-1',
      orderId: 'o-1',
      orderNo: 'OUT-1',
      skuId: 's-1',
      skuCode: 'A-1',
      skuName: '螺丝',
      unit: null,
      qtyToPick: 10,
      suggestedLocationCode: 'A-01',
      suggestedBatchNo: 'DEFAULT',
      suggestedLpns: [{ lpnId: 'lpn-1', lpnCode: 'P-1', quantity: 10 }],
      pickedQty: 0,
      pickedLocationCode: null,
      pickedBatchNo: null,
    },
  ],
};

vi.mock('../src/api/hooks', () => ({
  useProfileSnapshot: () => ({
    isLoading: false,
    data: { modules: { 'module.scenario': { settings: { feedbackSound: false } } } },
  }),
  usePickings: () => ({ isLoading: false, isPending: false, data: [picking] }),
  usePickPickingLine: () => ({ mutateAsync: pickLine, isPending: false }),
}));

afterEach(() => {
  cleanup();
  pickLine.mockClear();
});

function renderScenario(): void {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ConfigProvider button={{ autoInsertSpace: false }}>
        <AntApp>
          <PickScenario />
        </AntApp>
      </ConfigProvider>
    </QueryClientProvider>,
  );
}

async function scan(placeholder: string, value: string): Promise<void> {
  const user = userEvent.setup();
  const input = screen.getByPlaceholderText(placeholder);
  await user.clear(input);
  await user.type(input, `${value}{Enter}`);
}

describe('现场按托拣', () => {
  it('扫对库位后再扫托盘号，扫错不提交，扫齐才按整托确认', async () => {
    renderScenario();
    await scan('PK-…', 'PK-1');
    expect(screen.getByText('第 1 步：到 A-01 扫库位')).toBeInTheDocument();

    await scan('A-01', 'B-02');
    expect(screen.getByText('不是这一位：该行在 A-01')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('托盘号')).not.toBeInTheDocument();

    await scan('A-01', 'A-01');
    expect(screen.getByText('第 2 步：扫托盘。建议 P-1，也可以换别的整托')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('扫货物条码')).not.toBeInTheDocument();

    await scan('托盘号', 'P-9');
    expect(screen.getByText('托盘不存在：P-9')).toBeInTheDocument();
    expect(pickLine).not.toHaveBeenCalled();

    await scan('托盘号', 'P-1');
    expect(pickLine).toHaveBeenCalledWith({
      pickingNo: 'PK-1',
      body: {
        orderNo: 'OUT-1',
        skuCode: 'A-1',
        suggestedBatchNo: 'DEFAULT',
        pickedQty: 10,
        lpnCodes: ['P-1'],
      },
    });
    expect(await screen.findByText('A-1 已按托拣 P-1')).toBeInTheDocument();
  });

  it('扫另一托同样件数的货，按扫到的托盘确认', async () => {
    pickLine.mockResolvedValueOnce({
      pickingNo: 'PK-1',
      lineId: 'pl-1',
      pickedQty: 10,
      remainingToPick: 0,
      lpnCodes: ['P-2'],
    });
    renderScenario();
    await scan('PK-…', 'PK-1');
    await scan('A-01', 'A-01');
    await scan('托盘号', 'p-2');
    expect(lpnStock).toHaveBeenCalledWith('p-2');
    expect(pickLine).toHaveBeenCalledWith({
      pickingNo: 'PK-1',
      body: {
        orderNo: 'OUT-1',
        skuCode: 'A-1',
        suggestedBatchNo: 'DEFAULT',
        pickedQty: 10,
        lpnCodes: ['P-2'],
      },
    });
    expect(await screen.findByText('A-1 已按托拣 P-2')).toBeInTheDocument();
  });
});

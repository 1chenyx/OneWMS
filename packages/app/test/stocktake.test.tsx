import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp, ConfigProvider } from 'antd';
import StocktakePage from '../src/pages/StocktakePage';
import { api, type StocktakeDetail } from '../src/api/client';

/**
 * 盘点明细的箱码交互（与开单、库存查询共用 lib/scan）：
 *  - 扫箱码 = 定位：明细过滤到该 SKU 的行，并提示认出的是箱（不自动累计）；
 *  - 实盘数认「5箱」：按换算折成基本单位提交，回显双单位。
 */

const countMock = vi.fn();
const closeMock = vi.fn();
const cancelMock = vi.fn();
const createMock = vi.fn();

/** 1 箱 = 24 瓶的可乐（挂了箱码）+ 没有包装的螺丝 */
const skus = [
  {
    id: 's-3',
    skuCode: 'C-3',
    barcode: '6901234560003',
    reorderPoint: 0,
    unit: '瓶',
    packages: [{ unit: '箱', ratio: 24 }],
    packageBarcodes: { 箱: '690BOX' },
    name: '可乐',
    extData: {},
    createdAt: '2026-10-30T08:00:00.000Z',
    updatedAt: '2026-10-30T08:00:00.000Z',
  },
  {
    id: 's-1',
    skuCode: 'A-1',
    barcode: '6901234567892',
    reorderPoint: 50,
    unit: '个',
    name: '螺丝',
    extData: {},
    createdAt: '2026-10-30T08:00:00.000Z',
    updatedAt: '2026-10-30T08:00:00.000Z',
  },
];

const detail: StocktakeDetail = {
  id: 'st-1',
  stocktakeNo: 'ST-20261125-1',
  state: 'created',
  locationIds: null,
  note: null,
  createdAt: '2026-11-25T08:00:00.000Z',
  updatedAt: '2026-11-25T08:00:00.000Z',
  scope: '全场',
  lineCount: 2,
  countedCount: 0,
  lines: [
    { skuCode: 'C-3', name: '可乐', locationCode: 'DEFAULT', batchNo: 'DEFAULT', unit: '瓶', expectedQty: 100, countedQty: null, bookQty: 100, delta: null },
    { skuCode: 'A-1', name: '螺丝', locationCode: 'DEFAULT', batchNo: 'DEFAULT', unit: '个', expectedQty: 30, countedQty: null, bookQty: 30, delta: null },
  ],
};

vi.mock('../src/api/hooks', () => ({
  useProfileSnapshot: () => ({ isLoading: false, data: undefined }),
  useSkus: () => ({ isLoading: false, data: skus }),
  useStocktakes: () => ({ isLoading: false, data: [detail] }),
  useStocktakeDetail: () => ({ isLoading: false, data: detail }),
  useCountStocktake: () => ({ mutateAsync: countMock, isPending: false }),
  useCloseStocktake: () => ({ mutateAsync: closeMock, isPending: false }),
  useCancelStocktake: () => ({ mutateAsync: cancelMock, isPending: false }),
  useCreateStocktake: () => ({ mutateAsync: createMock, isPending: false }),
  useGs1Bind: () => ({ mutate: vi.fn(), isPending: false }),
  useLocations: () => ({ isLoading: false, data: [] }),
  useNextNumber: () => ({ isLoading: false, data: undefined }),
}));

const wrap = (ui: React.ReactNode) => (
  <QueryClientProvider client={new QueryClient()}>
    <ConfigProvider button={{ autoInsertSpace: false }}>
      <AntApp>{ui}</AntApp>
    </ConfigProvider>
  </QueryClientProvider>
);

const qtyInput = (skuCode: string) =>
  screen.getByRole('textbox', { name: `实盘数 ${skuCode} DEFAULT DEFAULT` });

describe('StocktakePage：明细的箱码定位与按箱录入', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    countMock.mockReset();
    countMock.mockResolvedValue(detail);
    // 箱码和编码不是 GS1。解析返回 plain 后，页面仍按箱码去对。
    vi.spyOn(api, 'gs1Parse').mockResolvedValue({ ok: true, kind: 'plain' });
    cleanup();
    document.body.innerHTML = '';
  });

  it('扫箱码过滤到该 SKU 的行并提示；实盘数「5箱」折成 120 瓶提交、双单位回显', async () => {
    const user = userEvent.setup();
    render(wrap(<StocktakePage />));

    await user.click(screen.getByRole('button', { name: '明细' }));
    const modal = await screen.findByRole('dialog');

    // 扫箱码：定位 + 提示认出的是箱；螺丝行被过滤掉，但箱码本身不产生任何提交
    await user.type(within(modal).getByPlaceholderText(/定位到这一行/), '690BOX{enter}');
    expect(await screen.findByText(/识别到箱码：C-3/)).toBeInTheDocument();
    expect(within(modal).getByText('只显示 C-3')).toBeInTheDocument();
    expect(within(modal).queryByText('螺丝')).not.toBeInTheDocument();
    expect(countMock).not.toHaveBeenCalled();

    // 录入中：文本层保留「5箱」，差异列已按折算值算（120 − 100）
    await user.type(qtyInput('C-3'), '5箱');
    expect(await within(modal).findByText('+20')).toBeInTheDocument(); // 差异列按折算值算（120 − 100）
    expect(qtyInput('C-3')).toHaveValue('5箱');

    await user.keyboard('{enter}');
    await waitFor(() =>
      expect(countMock).toHaveBeenCalledWith({
        no: 'ST-20261125-1',
        body: { skuCode: 'C-3', locationCode: 'DEFAULT', batchNo: 'DEFAULT', countedQty: 120 },
      }),
    );
    expect(await screen.findByText('C-3 实盘数已记录：120 瓶（5 箱）')).toBeInTheDocument();
    // 落盘后输入框回到折算结果
    expect(qtyInput('C-3')).toHaveValue('120');
  });

  it('基本条码 / 编码照旧定位；认不出的实盘数不提交', async () => {
    const user = userEvent.setup();
    render(wrap(<StocktakePage />));
    await user.click(screen.getByRole('button', { name: '明细' }));
    const modal = await screen.findByRole('dialog');

    await user.type(within(modal).getByPlaceholderText(/定位到这一行/), 'A-1{enter}');
    expect(await within(modal).findByText('只显示 A-1')).toBeInTheDocument();
    expect(screen.queryByText(/识别到箱码/)).not.toBeInTheDocument();

    // 「3盒」不是螺丝的单位：整条作废（「3」留下的草稿也不算数），不提交、退回未盘
    await user.type(qtyInput('A-1'), '3盒');
    await waitFor(() => expect(qtyInput('A-1')).toHaveValue('3盒'));
    expect(within(modal).queryByText('-27')).not.toBeInTheDocument(); // 差异列不按半截草稿算
    await user.type(qtyInput('A-1'), '{enter}');
    expect(countMock).not.toHaveBeenCalled();
    expect(qtyInput('A-1')).toHaveValue('');

    await user.type(qtyInput('A-1'), '12{enter}');
    await waitFor(() =>
      expect(countMock).toHaveBeenCalledWith({
        no: 'ST-20261125-1',
        body: { skuCode: 'A-1', locationCode: 'DEFAULT', batchNo: 'DEFAULT', countedQty: 12 },
      }),
    );
    expect(await screen.findByText('A-1 实盘数已记录：12 个')).toBeInTheDocument();
  });
});

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp, ConfigProvider } from 'antd';
import ReleasePage from '../src/pages/ReleasePage';
import type { ReleaseOrderView } from '../src/api/client';

/**
 * 释放页：待释放出库单和可承诺量缺口。
 * 模块关掉后不再给放行入口。
 */

const runMock = vi.fn();
let enabled = true;

const orders: ReleaseOrderView[] = [
  {
    orderNo: 'OUT-1',
    priority: 1,
    ok: false,
    lines: [{ skuCode: 'A-1', quantity: 8, available: 6, short: 2 }],
  },
  {
    orderNo: 'OUT-2',
    priority: 5,
    ok: true,
    lines: [{ skuCode: 'A-1', quantity: 2, available: 6, short: 0 }],
  },
];

vi.mock('../src/api/hooks', () => ({
  useProfileSnapshot: () => ({ data: { modules: { 'module.release': { enabled } } } }),
  useReleaseQueue: () => ({ data: enabled ? { orders } : undefined, isLoading: false }),
  useReleaseRun: () => ({ mutateAsync: runMock, isPending: false, variables: undefined }),
}));

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  enabled = true;
  runMock.mockReset();
});

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ConfigProvider button={{ autoInsertSpace: false }}>
        <AntApp>
          <ReleasePage />
        </AntApp>
      </ConfigProvider>
    </QueryClientProvider>,
  );
}

describe('释放页', () => {
  it('列出待释放的单，不够的写出缺口', () => {
    renderPage();
    expect(screen.getByText('OUT-1')).toBeInTheDocument();
    expect(screen.getByText('OUT-2')).toBeInTheDocument();
    expect(screen.getByText('A-1 还差 2')).toBeInTheDocument();
    expect(screen.getByText('够')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '按优先级全部放行' })).toBeInTheDocument();
  });

  it('放行指定的单，全部放行不带单号', async () => {
    runMock.mockResolvedValue({ released: ['OUT-2'], skipped: [], flushed: false });
    const user = userEvent.setup();
    renderPage();
    const buttons = screen.getAllByRole('button', { name: /^放行$/ });
    await user.click(buttons[1]!);
    expect(runMock).toHaveBeenCalledWith({ orderNo: 'OUT-2' });
    await user.click(screen.getByRole('button', { name: '按优先级全部放行' }));
    expect(runMock).toHaveBeenCalledWith({});
  });

  it('模块关掉后只提示，没有放行', () => {
    enabled = false;
    renderPage();
    expect(screen.getByText(/订单释放已关闭/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^放行$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '按优先级全部放行' })).not.toBeInTheDocument();
    expect(screen.queryByText('OUT-1')).not.toBeInTheDocument();
  });
});

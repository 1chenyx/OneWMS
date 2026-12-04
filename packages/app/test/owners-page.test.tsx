import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp, ConfigProvider } from 'antd';
import OwnersPage from '../src/pages/OwnersPage';
import type { Owner } from '../src/api/client';

/**
 * 货主页：档案和把未归属库存划给货主。
 * 模块关掉后不再给建档入口。
 */

const createMock = vi.fn();
const assignMock = vi.fn();

let enabled = true;

const owners: Owner[] = [
  {
    id: 'ow-1',
    ownerCode: 'OW-A',
    name: '甲货主',
    note: null,
    status: 'active',
    createdAt: '2026-11-07T08:00:00.000Z',
    updatedAt: '2026-11-07T08:00:00.000Z',
  },
];

vi.mock('../src/api/hooks', () => ({
  useProfileSnapshot: () => ({ data: { modules: { 'module.owner': { enabled } } } }),
  useOwners: () => ({ data: enabled ? owners : undefined, isLoading: false }),
  useCreateOwner: () => ({ mutateAsync: createMock, isPending: false }),
  useUpdateOwner: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useArchiveOwner: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useAssignOwner: () => ({ mutateAsync: assignMock, isPending: false }),
}));

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  enabled = true;
  createMock.mockReset();
  assignMock.mockReset();
});

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ConfigProvider button={{ autoInsertSpace: false }}>
        <AntApp>
          <OwnersPage />
        </AntApp>
      </ConfigProvider>
    </QueryClientProvider>,
  );
}

describe('货主页', () => {
  it('列出档案，名称就能建档', async () => {
    createMock.mockResolvedValue({ ownerCode: 'OW-B', name: '乙货主', status: 'active' });
    const user = userEvent.setup();
    renderPage();
    expect(screen.getByText('甲货主')).toBeInTheDocument();
    expect(screen.getByText('OW-A')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '建档' }));
    expect(await screen.findByText('编码或名称至少填一个')).toBeInTheDocument();
    expect(createMock).not.toHaveBeenCalled();

    await user.type(screen.getByRole('textbox', { name: '货主名称' }), '乙货主');
    await user.click(screen.getByRole('button', { name: '建档' }));
    expect(createMock).toHaveBeenCalledWith({ name: '乙货主' });
  });

  it('关掉后不再建档', () => {
    enabled = false;
    renderPage();
    expect(screen.getByText(/多货主已关闭/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '建档' })).not.toBeInTheDocument();
    expect(screen.queryByText('甲货主')).not.toBeInTheDocument();
  });
});

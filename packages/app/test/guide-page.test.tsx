import { describe, expect, it, afterEach } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ConfigProvider } from 'antd';
import { AppNavProvider, useAppNav } from '../src/app-nav';
import ModuleRail from '../src/components/ModuleRail';
import Topbar from '../src/components/Topbar';
import GuidePage from '../src/pages/GuidePage';
import { GuideMarkdown } from '../src/guide/markdown';
import { resetGuideMemory } from '../src/guide/chapters';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  resetGuideMemory();
});

function Probe() {
  const { page } = useAppNav();
  return (
    <>
      <span data-testid="page">{page}</span>
      <Topbar />
      <ModuleRail />
      <GuidePage />
    </>
  );
}

function renderGuide() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  client.setQueryData(['ui-pages'], { pages: [] });
  client.setQueryData(['connection'], { mode: 'lan' });
  return render(
    <ConfigProvider>
      <QueryClientProvider client={client}>
        <AppNavProvider>
          <Probe />
        </AppNavProvider>
      </QueryClientProvider>
    </ConfigProvider>,
  );
}

describe('使用教程', () => {
  it('顶栏进入后左边点章节，末尾能跳进对应页面', async () => {
    const user = userEvent.setup();
    renderGuide();

    expect(screen.getByRole('heading', { name: '第一次打开' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '使用教程' }));
    expect(screen.getByTestId('page')).toHaveTextContent('guide');
    expect(screen.getByRole('button', { name: '看板' }).style.background).toBe('transparent');

    await user.click(screen.getByRole('button', { name: '看库存' }));
    expect(screen.getByRole('heading', { name: '看库存' })).toBeInTheDocument();
    expect(screen.getByText(/可用量 = 当前余量/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '去库存' }));
    expect(screen.getByTestId('page')).toHaveTextContent('inventory');
  });

  it('搜索收窄目录，现象里的链接能跳到那一节', async () => {
    const user = userEvent.setup();
    renderGuide();

    await user.type(screen.getByLabelText('搜索教程'), '这个批次的可用量');
    expect(screen.getByRole('button', { name: '看库存' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '第一次打开' })).not.toBeInTheDocument();

    await user.clear(screen.getByLabelText('搜索教程'));
    const chapter = screen.getAllByTestId('guide-chapter').find((node) => node.textContent === '按现象查');
    expect(chapter).toBeTruthy();
    await user.click(chapter!);
    await user.click(within(screen.getByTestId('guide-detail')).getByRole('button', { name: '看库存' }));
    expect(screen.getByRole('heading', { name: '看库存' })).toBeInTheDocument();
  });

  it('缺了配图就不画，外链图片也不加载', () => {
    const { container } = render(
      <GuideMarkdown
        text={'![不会出现](missing.png)\n\n见 [看库存](#stock)'}
        onOpen={() => {}}
      />,
    );
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByRole('button', { name: '看库存' })).toBeInTheDocument();
  });
});

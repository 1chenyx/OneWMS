import type { ComponentType } from 'react';
import { Layout } from 'antd';
import './app.css';
import ProductsPage from './pages/ProductsPage';
import SkusPage from './pages/SkusPage';
import LocationsPage from './pages/LocationsPage';
import PartnersPage from './pages/PartnersPage';
import OwnersPage from './pages/OwnersPage';
import CarriersPage from './pages/CarriersPage';
import PrintSettingsPage from './pages/PrintSettingsPage';
import { InboundOrdersPage, OutboundOrdersPage } from './pages/OrdersPage';
import ReleasePage from './pages/ReleasePage';
import PutawayPage from './pages/PutawayPage';
import { LoadPage, PackPage, QcPage, ReviewPage } from './pages/StagePage';
import WavePage from './pages/WavePage';
import SeedPage from './pages/SeedPage';
import PickingsPage from './pages/PickingsPage';
import DashboardPage from './pages/DashboardPage';
import ReportsPage from './pages/ReportsPage';
import WorkbenchPage from './pages/WorkbenchPage';
import ScenarioPage from './pages/ScenarioPage';
import InventoryPage from './pages/InventoryPage';
import SerialsPage from './pages/SerialsPage';
import PalletsPage from './pages/PalletsPage';
import StocktakePage from './pages/StocktakePage';
import TransfersPage from './pages/TransfersPage';
import ScrapsPage from './pages/ScrapsPage';
import ExpiryPage from './pages/ExpiryPage';
import ChatPage from './pages/ChatPage';
import AgentsPage from './pages/AgentsPage';
import MemoryPage from './pages/MemoryPage';
import AiConfigPage from './pages/AiConfigPage';
import FlowsPage from './pages/FlowsPage';
import RulesPage from './pages/RulesPage';
import ModulesPage from './pages/ModulesPage';
import TemplatesPage from './pages/TemplatesPage';
import IntegrationsPage from './pages/IntegrationsPage';
import UsersPage from './pages/UsersPage';
import SettingsPage from './pages/SettingsPage';
import GuidePage from './pages/GuidePage';
import DynamicPage from './pages/DynamicPage';
import { ChatProvider } from './chat/ChatProvider';
import { AppNavProvider, useAppNav } from './app-nav';
import type { BuiltinPage, Page } from './app-nav';
import ModuleRail from './components/ModuleRail';
import AuthGate from './components/AuthGate';
import CommandPalette from './components/CommandPalette';
import Topbar from './components/Topbar';
import ChatDock from './components/ChatDock';

/**
 * 页面注册表：内置 page key → 组件。新增内置页面：BuiltinPage 加 key →
 * nav.ts 挂到对应大类 → 这里登记组件。使用教程只从顶栏进入，不写进 nav.ts。
 *
 * 类型收在 BuiltinPage 而不是开放后的 Page：漏登记一个内置页面会当场编译报错。
 * Page 自 B.6 起接纳运行时字符串（声明式模块的页面），这份穷尽性检查是
 * 开放之后唯一还留着的安全网，别顺手改成 Record<Page, …>——那样它就查不出任何东西了。
 */
const PAGE_COMPONENTS: Record<BuiltinPage, ComponentType> = {
  dashboard: DashboardPage,
  reports: ReportsPage,
  workbench: WorkbenchPage,
  scenario: ScenarioPage,
  products: ProductsPage,
  skus: SkusPage,
  locations: LocationsPage,
  partners: PartnersPage,
  owners: OwnersPage,
  carriers: CarriersPage,
  print: PrintSettingsPage,
  inbound: InboundOrdersPage,
  qc: QcPage,
  putaway: PutawayPage,
  outbound: OutboundOrdersPage,
  release: ReleasePage,
  wave: WavePage,
  seed: SeedPage,
  pickings: PickingsPage,
  review: ReviewPage,
  pack: PackPage,
  load: LoadPage,
  inventory: InventoryPage,
  serials: SerialsPage,
  pallets: PalletsPage,
  stocktakes: StocktakePage,
  transfers: TransfersPage,
  scraps: ScrapsPage,
  expiry: ExpiryPage,
  chat: ChatPage,
  agents: AgentsPage,
  memory: MemoryPage,
  'ai-config': AiConfigPage,
  flows: FlowsPage,
  rules: RulesPage,
  modules: ModulesPage,
  templates: TemplatesPage,
  integrations: IntegrationsPage,
  users: UsersPage,
  settings: SettingsPage,
  guide: GuidePage,
};

/**
 * 布局壳：左侧窄栏只放功能大类（看板/作业/档案/智能助手/系统）。
 * 点击大类立刻浮出功能块，指针停住稍候也会浮出（网格，不占一列侧栏），点功能才进页面。
 * 当前页所属大类由 page 推出并高亮。
 * 分组原则见 nav.ts：看板 = 只读分析视图（运营/效期）；作业 = 高频日常运营；
 * 档案 = 基础主数据（供应商等后续挂这里）；
 * 智能助手 = AI 使用与配置；系统 = 流程、规则、模块、模板市场、对接、打印设置、应用设置。刷新后落在运营看板。
 * 不引路由库：state 切页够用，等页面再多再上 react-router。
 * AppNavProvider 最外层提供 navigate——AI 聊天的后置动作可从任意页面跳到
 * 目标管理页（携带一次性 initialFilter）。
 */
export default function App() {
  return (
    <AppNavProvider>
      <AppShell />
    </AppNavProvider>
  );
}

/** 页面壳（AppNavProvider 内）：导航状态经 useAppNav 消费 */
function AppShell() {
  const { page } = useAppNav();
  // 查不到 = 不是内置页面，交给 DynamicPage 按 /api/ui/pages 的描述渲染（B.6）。
  // ⚠️ 这个 ?? 不能省：本项目未开 noUncheckedIndexedAccess，索引不到不会报错，
  //    会直接渲染 <undefined /> 把整个主区炸成白屏。
  const ActivePage = (PAGE_COMPONENTS as Partial<Record<Page, ComponentType>>)[page] ?? DynamicPage;

  return (
    // AuthGate 在最外层：module.rbac 停用时它直接放行，界面和从前一模一样；
    // 启用且未登录时整个壳（导航、顶栏、页面）都不渲染，只显示登录表单。
    <AuthGate>
      {/* antd Layout 只有内部有 Sider 时才横向排。左侧是自定义 rail，
          不写 row 的话导航会叠在主区上面。
          高度锁在视口里：列表、详情、对话都在主区里滚，不能把整个窗口撑开。 */}
      <Layout className="app-shell" style={{ height: '100%', overflow: 'hidden', flexDirection: 'row' }}>
        <ModuleRail />
        {/* Ctrl+K 全局搜索：功能再多也有直达入口，挂在壳级与页面无关 */}
        <CommandPalette />
        <Layout style={{ flex: 1, minWidth: 0, minHeight: 0, overflow: 'hidden' }}>
          <Topbar />
          <Layout.Content
            className="app-content"
            style={{
              flex: 1,
              minHeight: 0,
              overflow: 'hidden',
              padding: 24,
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {/* ChatProvider 在页面壳级：AI 对话状态跨页存活（切页不丢）。浮窗和整页共用这一份。 */}
            <ChatProvider>
              <div className="app-page" style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
                <ActivePage />
              </div>
              <ChatDock />
            </ChatProvider>
          </Layout.Content>
        </Layout>
      </Layout>
    </AuthGate>
  );
}

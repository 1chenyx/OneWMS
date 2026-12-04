import type { Page } from '../app-nav';
import open from './content/open.md?raw';
import boards from './content/boards.md?raw';
import locations from './content/locations.md?raw';
import goods from './content/goods.md?raw';
import partners from './content/partners.md?raw';
import inbound from './content/inbound.md?raw';
import qcPutaway from './content/qc-putaway.md?raw';
import outbound from './content/outbound.md?raw';
import fulfill from './content/fulfill.md?raw';
import stock from './content/stock.md?raw';
import upkeep from './content/upkeep.md?raw';
import flows from './content/flows.md?raw';
import rules from './content/rules.md?raw';
import modules from './content/modules.md?raw';
import print from './content/print.md?raw';
import settings from './content/settings.md?raw';
import ai from './content/ai.md?raw';
import aiConfig from './content/ai-config.md?raw';
import floor from './content/floor.md?raw';
import stuck from './content/stuck.md?raw';

export interface GuideLink {
  page: Page;
  label: string;
}

export interface GuideChapter {
  id: string;
  group: string;
  title: string;
  body: string;
  links: readonly GuideLink[];
}

export const GUIDE_GROUPS = ['开始', '建档', '入库', '出库', '库存', '系统', '智能助手', '现场', '碰到问题'] as const;

export const GUIDE_CHAPTERS: readonly GuideChapter[] = [
  {
    id: 'open',
    group: '开始',
    title: '第一次打开',
    body: open,
    links: [
      { page: 'dashboard', label: '去运营看板' },
      { page: 'workbench', label: '去作业台' },
    ],
  },
  {
    id: 'boards',
    group: '开始',
    title: '看板和报表',
    body: boards,
    links: [
      { page: 'dashboard', label: '去运营看板' },
      { page: 'expiry', label: '去效期看板' },
      { page: 'reports', label: '去报表' },
    ],
  },
  {
    id: 'locations',
    group: '建档',
    title: '库位',
    body: locations,
    links: [{ page: 'locations', label: '去库位管理' }],
  },
  {
    id: 'goods',
    group: '建档',
    title: '货品',
    body: goods,
    links: [
      { page: 'skus', label: '去货品档案' },
      { page: 'products', label: '去规格款' },
    ],
  },
  {
    id: 'partners',
    group: '建档',
    title: '往来单位',
    body: partners,
    links: [
      { page: 'partners', label: '去往来单位' },
      { page: 'carriers', label: '去承运商' },
    ],
  },
  {
    id: 'inbound',
    group: '入库',
    title: '收货',
    body: inbound,
    links: [{ page: 'inbound', label: '去入库单' }],
  },
  {
    id: 'qc-putaway',
    group: '入库',
    title: '质检和上架',
    body: qcPutaway,
    links: [
      { page: 'qc', label: '去质检' },
      { page: 'putaway', label: '去上架' },
    ],
  },
  {
    id: 'outbound',
    group: '出库',
    title: '出库单',
    body: outbound,
    links: [
      { page: 'outbound', label: '去出库单' },
      { page: 'release', label: '去释放' },
    ],
  },
  {
    id: 'fulfill',
    group: '出库',
    title: '拣货到发货',
    body: fulfill,
    links: [
      { page: 'wave', label: '去波次' },
      { page: 'pickings', label: '去拣货单' },
      { page: 'review', label: '去复核' },
      { page: 'pack', label: '去打包' },
      { page: 'load', label: '去装车' },
      { page: 'seed', label: '去分播' },
    ],
  },
  {
    id: 'stock',
    group: '库存',
    title: '看库存',
    body: stock,
    links: [
      { page: 'inventory', label: '去库存' },
      { page: 'expiry', label: '去效期看板' },
    ],
  },
  {
    id: 'upkeep',
    group: '库存',
    title: '盘点、调拨和报损',
    body: upkeep,
    links: [
      { page: 'stocktakes', label: '去盘点' },
      { page: 'transfers', label: '去调拨单' },
      { page: 'scraps', label: '去报损单' },
      { page: 'serials', label: '去序列号' },
      { page: 'pallets', label: '去托盘' },
    ],
  },
  {
    id: 'flows',
    group: '系统',
    title: '流程开关',
    body: flows,
    links: [{ page: 'flows', label: '去流程' }],
  },
  {
    id: 'rules',
    group: '系统',
    title: '规则和编号',
    body: rules,
    links: [{ page: 'rules', label: '去规则' }],
  },
  {
    id: 'modules',
    group: '系统',
    title: '模块',
    body: modules,
    links: [{ page: 'modules', label: '去模块' }],
  },
  {
    id: 'print',
    group: '系统',
    title: '打印',
    body: print,
    links: [{ page: 'print', label: '去打印设置' }],
  },
  {
    id: 'settings',
    group: '系统',
    title: '设置和备份',
    body: settings,
    links: [
      { page: 'settings', label: '去设置' },
      { page: 'templates', label: '去模板市场' },
    ],
  },
  {
    id: 'ai',
    group: '智能助手',
    title: '对话和导入',
    body: ai,
    links: [
      { page: 'chat', label: '去 AI 对话' },
      { page: 'ai-config', label: '去 AI 模型' },
      { page: 'memory', label: '去 AI 记忆' },
    ],
  },
  {
    id: 'ai-config',
    group: '智能助手',
    title: '改配置和对接',
    body: aiConfig,
    links: [
      { page: 'chat', label: '去 AI 对话' },
      { page: 'agents', label: '去助手管理' },
      { page: 'integrations', label: '去对接' },
    ],
  },
  {
    id: 'floor',
    group: '现场',
    title: '作业台和现场',
    body: floor,
    links: [
      { page: 'workbench', label: '去作业台' },
      { page: 'scenario', label: '去场景作业' },
    ],
  },
  {
    id: 'stuck',
    group: '碰到问题',
    title: '按现象查',
    body: stuck,
    links: [],
  },
];

const byId = new Map(GUIDE_CHAPTERS.map((chapter) => [chapter.id, chapter]));

let remembered = 'open';

export function chapterById(id: string): GuideChapter | undefined {
  return byId.get(id);
}

export function rememberedChapter(): string {
  return byId.has(remembered) ? remembered : 'open';
}

export function rememberChapter(id: string): void {
  if (byId.has(id)) remembered = id;
}

/** 测试之间清掉上次停在哪一节，避免串章。 */
export function resetGuideMemory(): void {
  remembered = 'open';
}

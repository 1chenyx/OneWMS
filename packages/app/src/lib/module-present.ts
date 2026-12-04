/**
 * 流程页和模块页的说法。
 * 名字和长说明以服务端目录为准。这里决定流程图上的方块、开关，以及模块卡片写什么。
 */

export type FlowLane = 'inbound' | 'outbound';

export interface ModulePresentation {
  name: string;
  line: string;
}

/** 流程图上的方块。带 moduleId 的是可开关步骤，关掉后箭头绕过它。 */
export interface FlowNodeDef {
  id: string;
  lane: FlowLane;
  label: string;
  /** 这一步干什么。流程图上常驻，不拨开关也能看见。 */
  purpose: string;
  moduleId?: string;
  /** 跟某个模块一起出现，但不在这个方块上再放一个开关 */
  toggle?: boolean;
}

/** 挂在已有方块上的开关，不新增方块。 */
export interface FlowTagDef {
  moduleId: string;
  lane: FlowLane;
  nodeId: string;
  label: string;
  /** 这颗小开关干什么。和步骤说明一样常驻。 */
  purpose: string;
}

export interface CapabilityCardCopy {
  moduleId: string;
  /** page = 作业里多一个页面；action = 原来的页面上多一个动作 */
  group: 'page' | 'action';
  place: string;
  detail: string;
  onResult: string;
  offResult: string;
}

export const MODULE_PRESENT: Record<string, ModulePresentation> = {
  'module.asn': { name: '到货预报', line: '货没到可以先预报，到了再收' },
  'module.qc': { name: '质检', line: '收货之后必须质检，再上架' },
  'module.putaway': { name: '上架作业', line: '收货之后必须上架，再结束' },
  'module.release': { name: '订单释放', line: '出库先看库存够不够发整张单，够了才放行' },
  'module.gs1': { name: 'GS1 条码', line: '扫标准码时拆出商品、批次、效期和数量' },
  'module.packaging': { name: '多级包装', line: '在已有包装换算上登记尺寸，拣货给出整箱建议' },
  'module.wave': { name: '波次', line: '多张出库单合成一波，按库位一次拣完' },
  'module.batchpick': { name: '分播', line: '多张出库单按格口播种，边拣边分' },
  'module.picking': { name: '拣货', line: '出库先拣货，拣完是已拣货，再发货' },
  'module.review': { name: '复核', line: '拣完之后必须复核，再打包' },
  'module.pack': { name: '打包', line: '复核之后必须打包' },
  'module.load': { name: '装车', line: '发货前必须装车' },
  'module.reservation': { name: '拣货占用', line: '进入拣货时先占住可用量' },
  'module.partial': { name: '短收短发', line: '收货或发货可以按实数入账' },
  'module.reversal': { name: '单据冲销', line: '已收货、已发货仍可取消并回冲' },
  'module.return': { name: '退货', line: '按原单做客退或退供' },
  'module.carrier': { name: '承运商发运', line: '发货时登记承运商和运单号' },
  'module.owner': { name: '多货主', line: '库存、单据和冻结按货主分开' },
  'module.warehouse': { name: '多仓', line: '库位可以划进不同仓库' },
  'module.zone': { name: '库区', line: '按启用的分类限制库位能收货、上架还是发货' },
  'module.serial': { name: '序列号', line: '需要一物一码的商品按号收发' },
  'module.lpn': { name: '托盘', line: '把库位上的货装托，整托移走或按托拣出' },
  'module.replenish': { name: '补货', line: '按安全库存缺口开入库单' },
  'core.wms': { name: '仓储基础', line: '入库和出库的基本步骤' },
  'core.ai': { name: 'AI 助手', line: '助手的人设和工具授权' },
  'core.memory': { name: 'AI 记忆', line: '对话里记住的偏好和约定' },
};

export const FLOW_NODES: readonly FlowNodeDef[] = [
  { id: 'created', lane: 'inbound', label: '建单', purpose: '记下要收的货和数量。这一步还不加库存。' },
  { id: 'announced', lane: 'inbound', label: '预报', moduleId: 'module.asn', purpose: '货还没到，先登记预计到货。' },
  { id: 'received', lane: 'inbound', label: '收货', purpose: '按单点收，库存加上。货先落在收货库位。' },
  { id: 'inspected', lane: 'inbound', label: '质检', moduleId: 'module.qc', purpose: '查这批货合不合格。不合格的不要上架。' },
  { id: 'putaway', lane: 'inbound', label: '上架', moduleId: 'module.putaway', purpose: '把收到的货放到存货区或拣货区的库位。' },
  { id: 'done', lane: 'inbound', label: '完成', purpose: '这张入库单做完，不再往下走。' },
  { id: 'created', lane: 'outbound', label: '建单', purpose: '记下要发的货和数量。这一步还不扣库存。' },
  {
    id: 'released',
    lane: 'outbound',
    label: '释放',
    moduleId: 'module.release',
    purpose: '看可用库存够不够发整张单。够了才允许往后做，不够的留下。不占库存，也不扣库存。',
  },
  { id: 'waved', lane: 'outbound', label: '波次', moduleId: 'module.wave', purpose: '把多张出库单收成一批，同一个库位的货一次拣完。' },
  { id: 'picking', lane: 'outbound', label: '拣货', moduleId: 'module.picking', purpose: '到库位把货拣出来。拣货单关单时扣库存。' },
  {
    id: 'picked',
    lane: 'outbound',
    label: '已拣货',
    moduleId: 'module.picking',
    toggle: false,
    purpose: '拣货单关单之后。跟着拣货，不能单独关。库存已经扣过，后面不再扣第二次。',
  },
  { id: 'reviewed', lane: 'outbound', label: '复核', moduleId: 'module.review', purpose: '核对拣出来的品种和数量。不对就先不要打包。' },
  { id: 'packed', lane: 'outbound', label: '打包', moduleId: 'module.pack', purpose: '把核对过的货装成包裹。' },
  { id: 'loaded', lane: 'outbound', label: '装车', moduleId: 'module.load', purpose: '把包裹装上车，准备发出。' },
  { id: 'shipped', lane: 'outbound', label: '发货', purpose: '货离开仓库。前面没走过拣货关单的，库存在这一步扣。' },
  { id: 'done', lane: 'outbound', label: '完成', purpose: '这张出库单做完，不再往下走。' },
];

export const FLOW_TAGS: readonly FlowTagDef[] = [
  {
    moduleId: 'module.partial',
    lane: 'inbound',
    nodeId: 'received',
    label: '按实数',
    purpose: '实收可以比单据少。和发货上的「按实数」是同一个开关。',
  },
  {
    moduleId: 'module.reversal',
    lane: 'inbound',
    nodeId: 'received',
    label: '可冲销',
    purpose: '已经收货的单还能取消。和发货上的「可冲销」是同一个开关。',
  },
  {
    moduleId: 'module.reservation',
    lane: 'outbound',
    nodeId: 'picking',
    label: '占库存',
    purpose: '一进入拣货就先占住可用量，别人不能再拿走。',
  },
  {
    moduleId: 'module.partial',
    lane: 'outbound',
    nodeId: 'shipped',
    label: '按实数',
    purpose: '实发可以比单据少。和收货上的「按实数」是同一个开关。',
  },
  {
    moduleId: 'module.reversal',
    lane: 'outbound',
    nodeId: 'shipped',
    label: '可冲销',
    purpose: '已经发货的单还能取消。和收货上的「可冲销」是同一个开关。',
  },
];

const FLOW_RESULT: Record<string, { on: string; off: string }> = {
  'module.asn': {
    on: '打开后，收货前可以先预报。货没到也能把单子停在这一步',
    off: '关掉后，从建单直接到收货',
  },
  'module.qc': {
    on: '打开后，收货后必须先质检，再上架。质检在质检页做。库存已经在收货时加上',
    off: '关掉后，收货后直接上架或结束。已经在质检的单还能做完',
  },
  'module.release': {
    on: '打开后，新出库单先停在待释放。可用库存够发整张单，才在释放页放行，然后才能组波、拣货或发货。不够的整张留下，不占库存',
    off: '关掉后，新出库单不再等放行，建完就走后面还开着的步骤。已经停在待释放的，打开出库单时会自动放行',
  },
  'module.wave': {
    on: '打开后，出库单要先在波次页组成一波，再按库位一起拣',
    off: '关掉后，不组波，一张单直接去拣货或发货。已经组进波次的还能做完',
  },
  'module.putaway': {
    on: '打开后，收货后必须先上架再结束。上架在上架页做，把货放到存货区或拣货区',
    off: '关掉后，收完可以直接结束，货留在收货库位。已经在上架的还能结束',
  },
  'module.picking': {
    on: '打开后，必须先拣货。拣完关单后是已拣货，库存这时扣掉，然后再复核或发货。不能从出库单直接发货',
    off: '关掉后，跳过拣货和已拣货。发货时才扣库存。已经在拣的单还能发货或取消，已经拣完的还能发货',
  },
  'module.review': {
    on: '打开后，发货前必须在复核页核对品种和数量。这一步不扣库存',
    off: '关掉后，跳过复核。已经复核的单还能继续',
  },
  'module.pack': {
    on: '打开后，发货前必须在打包页把货装成包裹。这一步不扣库存',
    off: '关掉后，跳过打包。已经打包的单还能继续',
  },
  'module.load': {
    on: '打开后，发货前必须在装车页把包裹装上车。这一步不扣库存',
    off: '关掉后，跳过装车。已经装车的单还能发货',
  },
  'module.reservation': {
    on: '打开后，一进入拣货就占住这部分可用量，别人不能再拿走。发货或取消后放开',
    off: '关掉后，拣货不再占库存，要等发货或拣货关单才扣',
  },
  'module.partial': {
    on: '打开后，收货和发货可以按实际数量入账，可以比单据少',
    off: '关掉后，收货和发货都必须按单上的数量整单入账',
  },
  'module.reversal': {
    on: '打开后，已经收货或已经发货的单还能取消，库存按原数冲回去',
    off: '关掉后，收货或发货之后不能再取消冲销',
  },
};

/** 开关两句。流程图上常驻，确认弹窗只用其中一句。 */
export function flowSwitchCopy(moduleId: string): { on: string; off: string } | undefined {
  return FLOW_RESULT[moduleId];
}

export const CAPABILITY_CARDS: readonly CapabilityCardCopy[] = [
  {
    moduleId: 'module.serial',
    group: 'page',
    place: '作业里会出现「序列号」',
    detail: '收发时要填写每一件的号',
    onResult: '打开后，作业里会出现序列号',
    offResult: '关掉后，作业里不再出现序列号',
  },
  {
    moduleId: 'module.lpn',
    group: 'page',
    place: '作业里会出现「托盘」',
    detail: '可以把库位上的货装托，整托移走或按托拣出',
    onResult: '打开后，作业里会出现托盘',
    offResult: '关掉后，作业里不再出现托盘',
  },
  {
    moduleId: 'module.warehouse',
    group: 'action',
    place: '库位页可以新建仓库，把库位划进去',
    detail: '',
    onResult: '打开后，库位页可以新建仓库，把库位划进去',
    offResult: '关掉后，不能再新建仓库或把库位划进仓库',
  },
  {
    moduleId: 'module.zone',
    group: 'action',
    place: '库位页可以新建库区，不同分类能做的事不一样',
    detail: '用哪些分类在规则页勾选。收货区收货，存货区和拣货区上架，拣货区和发货区出库。关掉的分类不再限制。未分区不限制',
    onResult: '打开后，库位页可以新建库区。用哪些分类在规则页勾选',
    offResult: '关掉后，不能再新建库区或把库位划进库区，分类也不再限制作业',
  },
  {
    moduleId: 'module.return',
    group: 'action',
    place: '出入库单可以按原单开客退或退供',
    detail: '',
    onResult: '打开后，出入库单可以按原单开客退或退供',
    offResult: '关掉后，不能再开新的退货单',
  },
  {
    moduleId: 'module.batchpick',
    group: 'page',
    place: '作业里会出现「分播」',
    detail: '多张出库单按勾选顺序分到格口，边拣边分。和波次不能同时用在同一张单上',
    onResult: '打开后，作业里会出现分播',
    offResult: '关掉后，作业里不再出现分播',
  },
  {
    moduleId: 'module.replenish',
    group: 'action',
    place: '库存偏低时，可以按缺口开一张入库单',
    detail: '',
    onResult: '打开后，库存偏低时可以按缺口开一张入库单',
    offResult: '关掉后，不能再按缺口开入库单',
  },
];

export function presentOf(id: string): ModulePresentation {
  return MODULE_PRESENT[id] ?? { name: id, line: '' };
}

export function oneLine(id: string, description: string): string {
  const known = MODULE_PRESENT[id]?.line;
  if (known) return known;
  const sentence = description.split(/[。！？]/)[0]?.trim();
  return sentence || '已安装的能力';
}

export function isFlowModule(id: string): boolean {
  return FLOW_NODES.some((node) => node.moduleId === id) || FLOW_TAGS.some((tag) => tag.moduleId === id);
}

export function capabilityCard(id: string): CapabilityCardCopy | undefined {
  return CAPABILITY_CARDS.find((item) => item.moduleId === id);
}

export function flowResult(moduleId: string, enabled: boolean): string {
  const row = FLOW_RESULT[moduleId];
  const line = row ? (enabled ? row.on : row.off) : enabled ? '打开这项' : '关掉这项';
  return `${line}。已经做完的单据不变。`;
}

export function capabilityResult(moduleId: string, enabled: boolean, name: string): string {
  const card = capabilityCard(moduleId);
  if (card) return `${enabled ? card.onResult : card.offResult}。已经做完的单据不变。`;
  return enabled
    ? `打开后，可以使用${name}。已经做完的单据不变。`
    : `关掉后，不再使用${name}。已经做完的单据不变。`;
}

export function laneTitle(lane: FlowLane): string {
  return lane === 'inbound' ? '入库' : '出库';
}

/** 影响报告里的模块 id、流程 key 换成页面上的叫法。对不上的原样留下。 */
export function humanizeImpact(text: string, nameOf: (id: string) => string): string {
  return text
    .replace(/\b(?:module|core)\.[A-Za-z0-9][A-Za-z0-9._-]*/g, (id) => {
      const name = nameOf(id);
      return name === id ? id : name;
    })
    .replaceAll('「inbound」', '「入库」')
    .replaceAll('「outbound」', '「出库」');
}

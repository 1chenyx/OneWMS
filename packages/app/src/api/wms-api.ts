import type { ListPage } from './page';
import { request } from './request';

/** 包装单位换算（如 1 箱 = 24 瓶）：ratio 的分母是 SKU 的基本单位（Sku.unit） */
export interface SkuPackage {
  unit: string;
  ratio: number;
}

/** 与 @one/wms 的 SkuRecord 同形（前端不依赖 wms 包类型，只镜像 HTTP 契约） */
export interface Sku {
  id: string;
  skuCode: string;
  /** 条码（M18）：null = 未设置；同库唯一（扫码枪识读） */
  barcode: string | null;
  /** 安全库存（M20）：低库存预警阈值；0 = 不预警 */
  reorderPoint: number;
  /** 基本单位（A3）：库存与账面恒按它记；null = 不显示。挂了商品且自己没设 = 继承商品的默认单位 */
  unit: string | null;
  /** true = unit 来自所属商品的默认（改商品的默认单位会跟着变） */
  unitInherited?: boolean;
  /** 包装单位清单（录入用，开单时可选其一，系统换算成基本单位入账）。null / 缺省 = 没有包装 */
  packages?: SkuPackage[] | null;
  /** true = packages 来自所属商品的默认包装（改商品的默认包装会跟着变） */
  packagesInherited?: boolean;
  /** 包装级条码（箱码）：{"箱":"690..."}——扫这个码 = 识别该 SKU 并按「箱」录入。null / 缺省 = 没设 */
  packageBarcodes?: Record<string, string> | null;
  /** 登记过的 GTIN。没有时不出现。每码件数是扫一次折多少基本单位 */
  gtins?: { gtin: string; qtyPerCode: number }[];
  /**
   * 已登记且仍然和包装换算一致的包装层级。模块关闭或没有时不出现。
   * 含量沿用 packages，这里是尺寸、毛重和可选条码。
   */
  packLevels?: SkuPackLevel[];
  /** 档案状态（A2 软停用）：'archived' = 已停用（默认隐藏）；缺省 = 启用 */
  status?: string;
  name: string;
  /** 按序列号管理。缺省或 false = 只记数量。仅 module.serial 开启时有意义 */
  serialTracked?: boolean;
  /** 标准成本价，按基本单位。缺省 = 没标价 */
  costPrice?: number;
  /** 标准售价，按基本单位。缺省 = 没标价 */
  salePrice?: number;
  /** 固定上架库位。没指定时不出现 */
  putawayLocationCode?: string;
  /** 所属商品编码（多规格 SPU）。null / 缺省 = 没挂商品（独立、单规格 SKU） */
  productCode?: string | null;
  /** 规格组合，如 { 颜色: '红', 尺码: 'S' }。null / 缺省 = 无规格 */
  variantAttrs?: Record<string, string> | null;
  extData: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

/**
 * 规格组合的人话标签（清单列 / 单据选择器展示用）：`红 / S`；无规格返回 ''。
 * 顺序 = 商品 specDims 的声明序（服务端按维度顺序重建 variantAttrs，JSON 键序即展示序）。
 */
export function variantLabel(sku: Pick<Sku, 'variantAttrs'>): string {
  return sku.variantAttrs ? Object.values(sku.variantAttrs).join(' / ') : '';
}

/** SKU 展示名：名称 + 规格（`圆领T恤 · 红 / S`）——单据行选择器与清单统一走这个 */
export function skuLabel(sku: Pick<Sku, 'name' | 'variantAttrs'>): string {
  const spec = variantLabel(sku);
  return spec ? `${sku.name} · ${spec}` : sku.name;
}

export interface OrderLine {
  skuCode: string;
  name: string;
  /** 数量恒为基本单位（按包装录入的行已换算） */
  quantity: number;
  /** 基本单位（A3）：null = 不显示 */
  unit?: string | null;
  /** 录入快照：按包装单位录入时的原数量与单位（`2 箱`）；null = 按基本单位录入 */
  enteredQty?: number | null;
  enteredUnit?: string | null;
  /** 行目标库位编码（M21：上架归位的源桶） */
  locationCode?: string;
  /** 行批次（DEFAULT = 虚拟批次） */
  batchNo?: string;
  /** 行批次效期（A1 打印凭据）：null = 未声明 */
  batchExpiryDate?: string | null;
  /** 已入账净量。null = 没记过短收短发（按订单数量） */
  fulfilledQty?: number | null;
  /** 这一行的序列号。仅按件管理、且 module.serial 开启时才有 */
  serials?: string[];
  /** 基本单位单价。缺省 = 没标价 */
  unitPrice?: number;
  /** 行金额。缺省 = 没标价 */
  amount?: number;
}

export interface Order {
  id: string;
  orderNo: string;
  direction: 'in' | 'out';
  state: string;
  /** 往来单位展示（M21）：入库=供应商 / 出库=客户；null = 未关联 */
  partnerCode: string | null;
  partnerName: string | null;
  note: string | null;
  /** 原单号。有值表示这张单是退货 */
  returnOfOrderNo?: string | null;
  /** 预计到货日。有值表示这张入库单是到货预报 */
  expectedAt?: string | null;
  /** 补货单。true = 按安全库存缺口开出的入库单 */
  replenishment?: boolean;
  /** 质检结果。没有表示还没质检 */
  qcResult?: 'pass' | 'concession' | 'fail' | null;
  /** 写了批次的出库行：建议或锁定。没有则字段条件不成立 */
  batchConstraint?: 'prefer' | 'lock' | null;
  /** 写了库位的出库行：建议或锁定。没有则字段条件不成立 */
  locationConstraint?: 'prefer' | 'lock' | null;
  /** 质检说明 */
  qcNote?: string | null;
  /** 承运商。没有运单，或运单没挂承运商时不出现 */
  carrierCode?: string;
  carrierName?: string;
  /** 运单号。没有时不出现 */
  waybillNo?: string;
  /** 释放优先级。1 最先。订单释放关着且没填时不出现 */
  priority?: number;
  /** 货主。多货主关着或未归属时不出现 */
  ownerCode?: string;
  ownerName?: string;
  createdAt: string;
  updatedAt: string;
  lines: OrderLine[];
}

/** GET /api/replenishment */
export interface ReplenishmentSuggestion {
  skuCode: string;
  name: string;
  unit: string | null;
  total: number;
  held: number;
  reserved: number;
  available: number;
  reorderPoint: number;
  inboundOpen: number;
  suggestedQty: number;
}

/** GET /api/orders/:orderNo/returnable */
export interface ReturnableLine {
  skuCode: string;
  name: string;
  unit: string | null;
  batchNo: string;
  batchExpiryDate: string | null;
  locationCode: string;
  postedQty: number;
  remaining: number;
}

export interface ReturnableView {
  sourceOrderNo: string;
  sourceDirection: 'in' | 'out';
  direction: 'in' | 'out';
  lines: ReturnableLine[];
}

/** 商品（多规格 SPU，GET /api/products）：SKU 的上一级归组。基本单位与默认包装设在商品上，挂在下面的 SKU 不单独设置就继承 */
export interface Product {
  id: string;
  productCode: string;
  name: string;
  /** 规格维度定义（声明序 = 展示序）；空数组 = 无维度（单规格归组） */
  specDims: ProductSpecDim[];
  /** 默认基本单位（如 瓶 / 件）：库存按它记；null = 未设 */
  unit: string | null;
  /** 默认包装单位：开单可按包装录入，系统换算成基本单位入账；null = 无 */
  packages: SkuPackage[] | null;
  /** 档案状态：'archived' = 已停用（默认隐藏）；缺省 = 启用 */
  status?: string;
  /** 已挂的规格 SKU 数（含停用档）——服务端联查补上 */
  skuCount: number;
  extData: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

/** 一个规格维度：维度名 + 全部取值（如 颜色 = [红, 黑]） */
export interface ProductSpecDim {
  name: string;
  values: string[];
}

/** 往来单位（M21，GET /api/partners；供应商/客户统一档案，kind 区分） */
export interface Partner {
  id: string;
  partnerCode: string;
  kind: 'supplier' | 'customer';
  name: string;
  contact: string | null;
  phone: string | null;
  address: string | null;
  note: string | null;
  extData: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

/** 拣货单（M21，GET /api/pickings）：聚合「拣货中」出库单的作业单 */
export interface Picking {
  id: string;
  pickingNo: string;
  /** 'created'（拣货中）/ 'closed'（已关单）/ 'canceled'（已取消）——固定生命周期 */
  state: string;
  note: string | null;
  createdAt: string;
  updatedAt: string;
  lines: PickingLine[];
}

export interface WaveSummary {
  id: string;
  waveNo: string;
  /** open 待拣 / picking 已生成拣货单 / canceled 已取消 */
  state: string;
  note: string | null;
  pickingNo: string | null;
  orderNos: string[];
  createdAt: string;
  updatedAt: string;
}

export interface WaveWalkLine {
  locationCode: string;
  skuCode: string;
  skuName: string;
  unit: string | null;
  batchNo: string;
  quantity: number;
  orders: { orderNo: string; quantity: number }[];
}

export interface WaveDetail {
  id: string;
  waveNo: string;
  state: string;
  note: string | null;
  pickingNo: string | null;
  createdAt: string;
  updatedAt: string;
  orders: { orderId: string; orderNo: string; state: string; partnerName: string | null }[];
  walk: WaveWalkLine[];
}

export interface BatchSummary {
  id: string;
  batchNo: string;
  /** open 待分播 / picking 已生成拣货单 / canceled 已取消 */
  state: string;
  note: string | null;
  pickingNo: string | null;
  orderNos: string[];
  binCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface BatchWalkLine {
  locationCode: string;
  skuCode: string;
  skuName: string;
  unit: string | null;
  batchNo: string;
  quantity: number;
  orders: { orderNo: string; binNo: number; quantity: number }[];
}

export interface BatchDetail {
  id: string;
  batchNo: string;
  state: string;
  note: string | null;
  pickingNo: string | null;
  createdAt: string;
  updatedAt: string;
  orders: { orderId: string; orderNo: string; state: string; partnerName: string | null; binNo: number }[];
  walk: BatchWalkLine[];
}

export interface PickingLine {
  id: string;
  orderId: string;
  orderNo: string;
  skuId: string;
  skuCode: string;
  skuName: string;
  /** 数量单位（A3）：null = 不显示 */
  unit?: string | null;
  qtyToPick: number;
  suggestedLocationCode: string;
  suggestedBatchNo: string;
  /** 累计实拣量（0 = 未拣） */
  pickedQty: number;
  /** 实拣桶（null = 未拣 / 用建议桶） */
  pickedLocationCode: string | null;
  pickedBatchNo: string | null;
  /** 一行拆成多桶时的实绩。没有拆桶时可以不带 */
  allocations?: { locationCode: string; batchNo: string; quantity: number }[];
  /** 建单时建议整托拣的托 */
  suggestedLpns?: { lpnId: string; lpnCode: string; quantity: number }[];
  /** 已经确认按整托拣走的托 */
  lpns?: { lpnCode: string; batchNo: string; quantity: number }[];
}

// ── 运营看板（M21）：五维度独立类型/端点/queryKey，便于后续扩展新维度 ──

export interface DashboardOverview {
  skuCount: number;
  totalQuantity: number;
  openOrderCount: number;
  locationCount: number;
  locationUsedCount: number;
  openPickingCount: number;
  activeHoldCount: number;
  expiringSoonCount: number;
}

export interface FlowTrendPoint {
  day: string;
  inbound: number;
  outbound: number;
}

export interface LocationDistribution {
  locationCode: string;
  quantity: number;
}

export interface OrderStateCount {
  direction: 'in' | 'out';
  state: string;
  count: number;
}

export interface AlertSummary {
  expiredCount: number;
  criticalCount: number;
  warningCount: number;
  holdCount: number;
  negativeCount: number;
  negativeBuckets: { skuCode: string; locationCode: string; batchNo: string; quantity: number }[];
}

/** 未结束作业的张数。调拨在途是 transferOpen 的子集。 */
export interface DashboardWorkload {
  inboundOpen: number;
  outboundOpen: number;
  pickingOpen: number;
  waveOpen: number;
  batchOpen: number;
  stocktakeOpen: number;
  transferOpen: number;
  transferInTransit: number;
  scrapOpen: number;
}

export interface DashboardSkuRank {
  skuCode: string;
  name: string;
  unit: string | null;
  quantity: number;
  available: number;
  held: number;
  reserved: number;
}

export interface DashboardLowStock {
  skuCode: string;
  name: string;
  unit: string | null;
  total: number;
  available: number;
  reorderPoint: number;
  shortage: number;
}

export interface DashboardHoldBrief {
  id: string;
  skuCode: string;
  name: string;
  quantity: number;
  reason: string;
  createdAt: string;
}

export interface DashboardStockFocus {
  onHand: number;
  held: number;
  reserved: number;
  available: number;
  lowStockCount: number;
  lowStock: DashboardLowStock[];
  topSkus: DashboardSkuRank[];
  holds: DashboardHoldBrief[];
  /** 库存金额。价格模块关着时是 null */
  stockValue: number | null;
  /** 今天已入账的入库金额。价格模块关着时是 null */
  todayInboundAmount: number | null;
  /** 今天已入账的出库金额。价格模块关着时是 null */
  todayOutboundAmount: number | null;
}

export interface DashboardActivityRow {
  eventId: string;
  skuCode: string;
  name: string;
  locationCode: string;
  batchNo: string;
  delta: number;
  reason: string;
  orderNo: string | null;
  createdAt: string;
}

export interface DashboardUrgentRow {
  skuCode: string;
  name: string;
  batchNo: string;
  batchExpiryDate: string;
  daysLeft: number;
  level: 'expired' | 'critical' | 'warning';
  quantity: number;
  unit: string | null;
}

export interface InventoryRow {
  skuId: string;
  skuCode: string;
  name: string;
  quantity: number;
  /** 活动冻结合计（M19） */
  held: number;
  /** 拣货占用。缺省当 0。available = quantity − held − reserved */
  reserved?: number;
  available: number;
  /** 安全库存（M20）：>0 且 available < 它 → 低库存预警（前端标红/过滤） */
  reorderPoint: number;
  /** 数量单位（A3）：null = 不显示 */
  unit: string | null;
  /** 标准成本价。没标价时不出现 */
  costPrice?: number;
  /** 库存金额 = 余量 × 成本价。没标价时不出现 */
  stockValue?: number;
  /** 货主编码。多货主关着或未归属时不出现 */
  ownerCode?: string;
}

/** 库存页视角。按库位 / 批次 / 仓库，或按 SKU 但带了维度筛选。 */
export type InventorySliceView = 'sku' | 'location' | 'batch' | 'warehouse';

/** 视角行展开后的一桶。 */
export interface InventorySliceDetail {
  locationCode: string;
  locationName: string;
  batchNo: string;
  batchExpiryDate: string | null;
  quantity: number;
}

/** 一个视角上的合计。只含实物余量，没有冻结、预占、可用量。 */
export interface InventorySliceRow {
  key: string;
  skuCode: string;
  name: string;
  unit: string | null;
  quantity: number;
  locationCode?: string;
  locationName?: string;
  batchNo?: string;
  batchExpiryDate?: string | null;
  warehouseCode?: string | null;
  warehouseName?: string | null;
  /** 货主编码。多货主关着或未归属时不出现 */
  ownerCode?: string;
  details: InventorySliceDetail[];
}

export interface InventorySlicePage extends ListPage<InventorySliceRow> {
  view: InventorySliceView;
}

/** 库存分桶明细行（GET /api/inventory/buckets；Excel 导出到桶粒度用） */
export interface InventoryBucketRow {
  skuCode: string;
  name: string;
  /** 数量单位（A3）：null = 不显示 */
  unit: string | null;
  locationCode: string;
  batchNo: string;
  batchExpiryDate: string | null;
  quantity: number;
  /** 货主编码。未归属时不出现 */
  ownerCode?: string;
}

/** 库存流水行（GET /api/inventory/ledger；append-only 真相层，倒序） */
export interface LedgerRow {
  eventId: string;
  skuCode: string;
  name: string;
  locationCode: string;
  batchNo: string;
  batchExpiryDate: string | null;
  delta: number;
  reason: string;
  orderNo: string | null;
  createdAt: string;
}

/** 活动冻结行（M19，GET /api/holds；已释放的不在列——历史在事件账本） */
export interface Hold {
  id: string;
  skuId: string;
  skuCode: string;
  name: string;
  quantity: number;
  reason: string;
  createdAt: string;
  /** 货主编码。未归属时不出现 */
  ownerCode?: string;
}

/** 库位（GET /api/locations。未分仓时仓库字段为空；DEFAULT 虚拟桶不在列） */
export interface Location {
  id: string;
  locationCode: string;
  name: string;
  warehouseId?: string | null;
  warehouseCode?: string | null;
  warehouseName?: string | null;
  zoneId?: string | null;
  zoneCode?: string | null;
  zoneName?: string | null;
  zoneKind?: string | null;
  zoneKindLabel?: string | null;
  /** 库位最多放多少。不填表示不限 */
  capacity?: number | null;
  createdAt: string;
  updatedAt: string;
}

/** 一张待释放出库单的可承诺量。 */
export interface ReleaseGapLine {
  skuCode: string;
  locationCode?: string;
  quantity: number;
  available: number;
  short: number;
}

export interface ReleaseOrderView {
  orderNo: string;
  priority: number;
  ok: boolean;
  lines: ReleaseGapLine[];
}

export interface ReleaseRunResult {
  released: string[];
  skipped: { orderNo: string; lines: ReleaseGapLine[] }[];
  flushed: boolean;
}

/** POST /api/gs1/parse。plain 时页面按原来的条码和编码去对。 */
export interface Gs1ParseResult {
  ok: boolean;
  kind: 'gs1' | 'plain' | 'invalid';
  reason?: string;
  gtin?: string;
  batchNo?: string;
  expiry?: string;
  serial?: string;
  count?: number;
  countFromCode?: boolean;
  qtyPerCode?: number;
  quantity?: number;
  unit?: string;
  skuCode?: string;
  skuName?: string;
  archived?: boolean;
  bound?: boolean;
  fresh?: boolean;
}

/** 包装层级上的尺寸。含量必须和商品包装换算一致。 */
export interface SkuPackLevel {
  name: string;
  qtyPerLevel: number;
  barcode?: string | null;
  lengthMm?: number | null;
  widthMm?: number | null;
  heightMm?: number | null;
  weightG?: number | null;
}

export interface PackagingLevelInput {
  name: string;
  qtyPerLevel: number;
  barcode?: string | null;
  l?: number | null;
  w?: number | null;
  h?: number | null;
  weight?: number | null;
}

/** GET /api/packaging/cartons。模块关闭时接口仍返回，页面自己决定藏不藏。 */
export interface Carton {
  cartonCode: string;
  name: string;
  lengthMm: number;
  widthMm: number;
  heightMm: number;
}

export interface CartonInput {
  code: string;
  name: string;
  l: number | null;
  w: number | null;
  h: number | null;
}

/** POST /api/packaging/suggest。suggested 为空时看 reason。 */
export interface CartonSuggestion {
  suggested: {
    cartonCode: string;
    name: string;
    lengthMm: number;
    widthMm: number;
    heightMm: number;
  } | null;
  reason: string | null;
}

/** 承运商（GET /api/carriers）。快递、专线或自提。 */
export interface Carrier {
  carrierCode: string;
  name: string;
  serviceType: 'express' | 'line' | 'pickup';
  serviceLabel: string;
  settlement: string | null;
  contact: string | null;
  phone: string | null;
  note: string | null;
}

export interface ShipmentTrack {
  node: 'picked_up' | 'in_transit' | 'signed';
  label: string;
  note: string | null;
  at: string;
}

/** 一张出库单的运单（GET /api/shipments）。 */
export interface Shipment {
  orderNo: string;
  carrierCode: string | null;
  carrierName: string | null;
  waybillNo: string | null;
  packageCount: number | null;
  grossWeight: number | null;
  tracks: ShipmentTrack[];
}

/** 货主（GET /api/owners）。多货主关着时这个接口会拒绝。 */
export interface Owner {
  id: string;
  ownerCode: string;
  name: string;
  note: string | null;
  status: 'active' | 'archived';
  createdAt: string;
  updatedAt: string;
}

/** 仓库（GET /api/warehouses）。库位的上一层，不是库存桶。 */
export interface Warehouse {
  id: string;
  warehouseCode: string;
  name: string;
  locationCount: number;
  createdAt: string;
  updatedAt: string;
}

/** 库区（GET /api/zones）。库位的分类，不是库存桶。 */
export interface Zone {
  id: string;
  zoneCode: string;
  name: string;
  kind: string;
  kindLabel: string;
  warehouseCode: string | null;
  warehouseName: string | null;
  locationCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface WarehouseStockRow {
  skuCode: string;
  name: string;
  unit: string | null;
  locationCode: string;
  batchNo: string;
  quantity: number;
}

export interface WarehouseStock {
  warehouseCode: string;
  name: string;
  rows: WarehouseStockRow[];
}

/** 序列号（GET /api/serials）。lpnCode 只有装在托盘上才有。 */
export interface SerialRow {
  serialNo: string;
  skuCode: string;
  locationCode: string;
  batchNo: string;
  status: 'in' | 'out';
  lpnCode?: string;
}

/** 托盘清单（GET /api/lpns）。 */
export interface LpnRow {
  lpnCode: string;
  locationCode: string;
  lineCount: number;
}

export interface LpnStockLine {
  skuCode: string;
  batchNo: string;
  quantity: number;
}

/** 某个托盘上装了什么（GET /api/lpns/:code/stock）。 */
export interface LpnStock {
  lpnCode: string;
  locationCode: string;
  lines: LpnStockLine[];
}

/** 盘点单清单行（GET /api/stocktakes；scope 是编码展示，'全场' = 全仓） */
export interface Stocktake {
  id: string;
  stocktakeNo: string;
  state: string;
  locationIds: string[] | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
  scope: string[] | '全场';
  lineCount: number;
  countedCount: number;
}

/** 盘点明细行：expectedQty 创建时点账面快照；bookQty 当前账面；delta 实盘 − 当前账面 */
export interface StocktakeLine {
  skuCode: string;
  name: string;
  locationCode: string;
  batchNo: string;
  /** 数量单位（A3）：null = 不显示 */
  unit: string | null;
  expectedQty: number;
  countedQty: number | null;
  bookQty: number;
  delta: number | null;
}

export type StocktakeDetail = Stocktake & { lines: StocktakeLine[] };

/** wms.stocktake.close 响应：差异摘要（零差行不入列） */
export interface StocktakeCloseResult {
  stocktakeNo: string;
  state: string;
  totalLines: number;
  adjustedLines: number;
  adjustments: {
    skuCode: string;
    locationCode: string;
    batchNo: string;
    expectedQty: number;
    countedQty: number;
    bookQty: number;
    delta: number;
  }[];
}

/** 调拨单清单行（GET /api/transfers；仓库编码是联查展示，库存按行的库位走） */
export interface Transfer {
  id: string;
  transferNo: string;
  /** 'created'（新建）/ 'inTransit'（在途）/ 'completed'（已完成）/ 'canceled'（已取消） */
  state: string;
  fromWarehouseId: string | null;
  toWarehouseId: string | null;
  fromWarehouse: string | null;
  toWarehouse: string | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
  lineCount: number;
}

export interface TransferDetailLine {
  skuCode: string;
  name: string;
  unit: string | null;
  fromLocationCode: string;
  toLocationCode: string;
  batchNo: string;
  quantity: number;
  serials?: string[];
}

export type TransferDetail = Transfer & { lines: TransferDetailLine[] };

/** 报损单清单行（GET /api/scraps） */
export interface Scrap {
  id: string;
  scrapNo: string;
  /** 'created'（待确认）/ 'confirmed'（已确认）/ 'canceled'（已取消） */
  state: string;
  note: string | null;
  createdAt: string;
  updatedAt: string;
  lineCount: number;
}

export interface ScrapDetailLine {
  skuCode: string;
  name: string;
  unit: string | null;
  locationCode: string;
  batchNo: string;
  quantity: number;
  serials?: string[];
}

export type ScrapDetail = Scrap & { lines: ScrapDetailLine[] };

/** 与 server 的 ExpiryLevel 同形（前端镜像 HTTP 契约，不依赖 server 包类型） */
export type ExpiryLevel = 'expired' | 'critical' | 'warning' | 'safe' | 'unknown';

/** 看板行：SKU × 批次 聚合（余量跨库位合计；level/daysLeft 由后端算好） */
export interface ExpiryBatchRow {
  skuId: string;
  skuCode: string;
  name: string;
  batchNo: string;
  batchExpiryDate: string | null;
  /** 距今天数：已过期为负、今天为 0、未登记为 null */
  daysLeft: number | null;
  level: ExpiryLevel;
  quantity: number;
  /** 数量单位（A3）：null = 不显示 */
  unit: string | null;
  /** 库位 × 余量明细（后端按余量降序）——行展开直出 */
  buckets: { locationCode: string; quantity: number }[];
}

/** 库存汇总分页。hasReserved 表示全库还有占用，不限于当前页。 */
export interface InventoryListPage extends ListPage<InventoryRow> {
  hasReserved: boolean;
}

/** GET /api/inventory/expiry 响应（today 供前端展示「截至」语境） */
export interface ExpiryBoard {
  today: string;
  rows: ExpiryBatchRow[];
}

/**
 * SKU 清单：q = 编码/名称/条码 模糊搜索（M18）；barcode = 条码精确匹配（不过滤停用）。
 * A2 软停用：默认只回启用档；includeArchived = 回全量（SKU 管理页勾选「显示已停用」时用）。
 * 不传 limit 时是全量数组；传入 limit 时是分页信封。
 */
function skus(query?: {
  q?: string;
  barcode?: string;
  /** 商品下钻：只回挂在该商品下的规格 SKU（裸数组，不分页） */
  productCode?: string;
  includeArchived?: boolean;
}): Promise<Sku[]>;
function skus(query: {
  q?: string;
  barcode?: string;
  includeArchived?: boolean;
  limit: number;
  offset?: number;
}): Promise<ListPage<Sku>>;
function skus(query?: {
  q?: string;
  barcode?: string;
  productCode?: string;
  includeArchived?: boolean;
  limit?: number;
  offset?: number;
}): Promise<Sku[] | ListPage<Sku>> {
  const params = new URLSearchParams();
  if (query?.q) params.set('q', query.q);
  if (query?.barcode) params.set('barcode', query.barcode);
  if (query?.productCode) params.set('productCode', query.productCode);
  if (query?.includeArchived) params.set('includeArchived', '1');
  writePage(params, query);
  const qs = params.toString();
  return request<Sku[] | ListPage<Sku>>(qs ? `/api/skus?${qs}` : '/api/skus');
}

/** 不传 limit 时是全量数组；传入 limit 时按更新时间倒序分页。 */
function orders(direction?: 'in' | 'out'): Promise<Order[]>;
function orders(
  direction: 'in' | 'out' | undefined,
  page: { q?: string; limit: number; offset?: number },
): Promise<ListPage<Order>>;
function orders(
  direction?: 'in' | 'out',
  page?: { q?: string; limit?: number; offset?: number },
): Promise<Order[] | ListPage<Order>> {
  const params = new URLSearchParams();
  if (direction) params.set('direction', direction);
  if (page?.q) params.set('q', page.q);
  writePage(params, page);
  const qs = params.toString();
  return request<Order[] | ListPage<Order>>(qs ? `/api/orders?${qs}` : '/api/orders');
}

/** 往来单位清单（M21）：kind = supplier/customer 过滤；q = 编码/名称模糊。不传 limit 时是全量数组。 */
function partners(query?: { kind?: 'supplier' | 'customer'; q?: string }): Promise<Partner[]>;
function partners(query: {
  kind?: 'supplier' | 'customer';
  q?: string;
  limit: number;
  offset?: number;
}): Promise<ListPage<Partner>>;
function partners(query?: {
  kind?: 'supplier' | 'customer';
  q?: string;
  limit?: number;
  offset?: number;
}): Promise<Partner[] | ListPage<Partner>> {
  const params = new URLSearchParams();
  if (query?.kind) params.set('kind', query.kind);
  if (query?.q) params.set('q', query.q);
  writePage(params, query);
  const qs = params.toString();
  return request<Partner[] | ListPage<Partner>>(qs ? `/api/partners?${qs}` : '/api/partners');
}

/** 商品清单（多规格 SPU）：q = 编码/名称模糊；默认只回启用档。不传 limit 时是全量数组。 */
function products(query?: { q?: string; includeArchived?: boolean }): Promise<Product[]>;
function products(query: {
  q?: string;
  includeArchived?: boolean;
  limit: number;
  offset?: number;
}): Promise<ListPage<Product>>;
function products(query?: {
  q?: string;
  includeArchived?: boolean;
  limit?: number;
  offset?: number;
}): Promise<Product[] | ListPage<Product>> {
  const params = new URLSearchParams();
  if (query?.q) params.set('q', query.q);
  if (query?.includeArchived) params.set('includeArchived', '1');
  writePage(params, query);
  const qs = params.toString();
  return request<Product[] | ListPage<Product>>(qs ? `/api/products?${qs}` : '/api/products');
}

/** 库存汇总。不传 limit 时是全量数组；传入 limit 时带 hasReserved。 */
function inventory(query?: { q?: string; skuCode?: string; lowOnly?: boolean; ownerCode?: string }): Promise<InventoryRow[]>;
function inventory(query: {
  q?: string;
  skuCode?: string;
  lowOnly?: boolean;
  ownerCode?: string;
  limit: number;
  offset?: number;
}): Promise<InventoryListPage>;
function inventory(query?: {
  q?: string;
  skuCode?: string;
  lowOnly?: boolean;
  ownerCode?: string;
  limit?: number;
  offset?: number;
}): Promise<InventoryRow[] | InventoryListPage> {
  const params = new URLSearchParams();
  if (query?.q) params.set('q', query.q);
  if (query?.skuCode) params.set('skuCode', query.skuCode);
  if (query?.lowOnly) params.set('lowOnly', '1');
  if (query?.ownerCode) params.set('ownerCode', query.ownerCode);
  writePage(params, query);
  const qs = params.toString();
  return request<InventoryRow[] | InventoryListPage>(qs ? `/api/inventory?${qs}` : '/api/inventory');
}

type LocationListQuery = {
  q?: string;
  /** 只返回这个仓库里的库位。与 unassigned 互斥。 */
  warehouseCode?: string;
  /** 只返回还没划进仓库的库位。 */
  unassigned?: boolean;
  /** 只返回这个库区里的库位。与 unzoned 互斥。 */
  zoneCode?: string;
  /** 只返回还没划进库区的库位。 */
  unzoned?: boolean;
};

/** 库位清单。不传 limit 时是全量数组；q 在服务端过滤。仓库范围也在服务端过滤。 */
function locations(query?: LocationListQuery): Promise<Location[]>;
function locations(query: LocationListQuery & { limit: number; offset?: number }): Promise<ListPage<Location>>;
function locations(query?: LocationListQuery & { limit?: number; offset?: number }): Promise<Location[] | ListPage<Location>> {
  const params = new URLSearchParams();
  if (query?.q) params.set('q', query.q);
  if (query?.unassigned) params.set('unassigned', '1');
  else if (query?.warehouseCode) params.set('warehouseCode', query.warehouseCode);
  if (query?.unzoned) params.set('unzoned', '1');
  else if (query?.zoneCode) params.set('zoneCode', query.zoneCode);
  writePage(params, query);
  const qs = params.toString();
  return request<Location[] | ListPage<Location>>(qs ? `/api/locations?${qs}` : '/api/locations');
}

/** GET /api/numbering。下一号只供预填，不占号。 */
export interface NumberingPlaceView {
  place: string;
  label: string;
  group: string;
  pattern: string;
  configured: string | null;
  invalid: string | null;
  reset: string;
  resetLabel: string;
  next: string;
}

export interface NumberingView {
  stored: boolean;
  patchOp: 'add' | 'replace';
  path: string;
  numbering: Record<string, string>;
  places: NumberingPlaceView[];
}

export type ReportValueType = 'text' | 'number' | 'date';

export type ReportFilterOp = 'eq' | 'neq' | 'contains' | 'in' | 'gt' | 'gte' | 'lt' | 'lte';

export interface ReportParameter {
  key: string;
  label: string;
  type: ReportValueType;
}

export type ReportFilterValue = string | number | { param: string } | Array<string | number>;

export interface ReportFilter {
  field: string;
  op: ReportFilterOp;
  value: ReportFilterValue;
}

export interface ReportSection {
  id: string;
  title: string;
  grain: string;
  columns: string[];
  filters: ReportFilter[];
  sort?: { field: string; dir: 'asc' | 'desc' };
}

export interface ReportDraft {
  reportId?: string;
  title: string;
  note?: string;
  parameters: ReportParameter[];
  sections: ReportSection[];
}

export interface StoredReport {
  reportId: string;
  title: string;
  note: string | null;
  parameters: ReportParameter[];
  sections: ReportSection[];
  updatedAt: string;
}

export interface ReportFieldInfo {
  id: string;
  label: string;
  type: ReportValueType;
  selective?: boolean;
}

export interface ReportGrainInfo {
  id: string;
  label: string;
  row: string;
  requireSelective: boolean;
  fields: ReportFieldInfo[];
}

export interface ReportCatalog {
  grains: ReportGrainInfo[];
  filterOps: Record<ReportValueType, ReportFilterOp[]>;
  notes: string[];
}

export interface ReportRunRequest {
  reportId: string;
  sectionId: string;
  params?: Record<string, string | number>;
  limit?: number;
  offset?: number;
}

export interface ReportRunPage {
  columns: { field: string; label: string; type: ReportValueType }[];
  rows: Array<Record<string, string | number | null>>;
  limit: number;
  offset: number;
  hasMore: boolean;
}

export const wmsApi = {
  numbering: (place?: string) =>
    request<NumberingView>(place ? `/api/numbering?place=${encodeURIComponent(place)}` : '/api/numbering'),
  products,
  /** 商品单条直查（含 skuCount）。不存在 → 400 WMS_PRODUCT_NOT_FOUND */
  product: (productCode: string) => request<Product>(`/api/products/${encodeURIComponent(productCode)}`),
  /**
   * 建商品（多规格 SPU）。productCode 留空走编号规则（PRD-0001）；
   * unit / packages 是默认基本单位与默认包装（挂在下面的 SKU 不单独设置就继承）；
   * specDims 不传 = 无维度（单规格归组），传了 = 之后每个规格组合用 createSku 挂上来。
   */
  createProduct: (body: {
    productCode?: string;
    name: string;
    specDims?: ProductSpecDim[];
    unit?: string;
    packages?: SkuPackage[];
    extData?: Record<string, unknown>;
  }) =>
    request<{ productId: string; productCode: string; name: string; specDims: ProductSpecDim[]; unit: string | null; packages: SkuPackage[] | null }>('/api/products', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  /** 改商品：只传要改的字段；specDims 整体替换且不能甩开已挂 SKU 的组合（400 WMS_SPEC_DIM_IN_USE） */
  updateProduct: (
    productCode: string,
    body: { name?: string; specDims?: ProductSpecDim[]; unit?: string; packages?: SkuPackage[]; extData?: Record<string, unknown> },
  ) =>
    request<{ productId: string; productCode: string; name: string; specDims: ProductSpecDim[]; unit: string | null; packages: SkuPackage[] | null }>(
      `/api/products/${encodeURIComponent(productCode)}`,
      { method: 'PUT', body: JSON.stringify(body) },
    ),
  /** 停用商品：列表隐藏、不再允许新挂/改挂规格；已挂 SKU 与库存照常 */
  archiveProduct: (productCode: string) =>
    request<{ productId: string; productCode: string; status: string }>(
      `/api/products/${encodeURIComponent(productCode)}/archive`,
      { method: 'POST' },
    ),
  unarchiveProduct: (productCode: string) =>
    request<{ productId: string; productCode: string; status: string }>(
      `/api/products/${encodeURIComponent(productCode)}/unarchive`,
      { method: 'POST' },
    ),
  skus,
  createSku: (body: {
    skuCode?: string;
    name: string;
    barcode?: string;
    reorderPoint?: number;
    unit?: string;
    /** 包装单位（需同时有 unit 作基本单位） */
    packages?: SkuPackage[];
    /** 包装级条码/箱码：键 = 包装单位名。全库所有码位互不重码 */
    packageBarcodes?: Record<string, string>;
    serialTracked?: boolean;
    /** 成本价，按基本单位。不传 = 不标价 */
    costPrice?: number | null;
    /** 售价，按基本单位。不传 = 不标价 */
    salePrice?: number | null;
    /** 挂到商品下（多规格）；与 variantAttrs 一起给，skuCode 留空则自动生成 `商品码-取值` */
    productCode?: string;
    variantAttrs?: Record<string, string>;
    /** 固定上架库位。不传 = 不指定 */
    putawayLocationCode?: string;
    extData?: Record<string, unknown>;
  }) =>
    request<{
      skuId: string;
      skuCode: string;
      name: string;
      barcode?: string;
      reorderPoint?: number;
      unit?: string | null;
      packageBarcodes?: Record<string, string> | null;
    }>('/api/skus', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  /** 编辑 SKU 档案：只传要改的字段（skuCode 是业务键不可改）；unit 传空串 = 清空 */
  updateSku: (
    skuCode: string,
    body: {
      name?: string;
      barcode?: string;
      reorderPoint?: number;
      unit?: string;
      /** 整体替换：不传 = 不改，传 [] = 清空。改比例不影响已开单据 */
      packages?: SkuPackage[];
      /** 包装级条码/箱码：整体替换；不传 = 不改，传 {} = 清空 */
      packageBarcodes?: Record<string, string>;
      serialTracked?: boolean;
      /** 不传 = 不改，null = 清空 */
      costPrice?: number | null;
      salePrice?: number | null;
      /** 换挂到别的商品：目标商品无维度则清空组合，有维度必须同时给新 variantAttrs */
      productCode?: string;
      /** 只改规格组合时可单独传（沿用现挂商品） */
      variantAttrs?: Record<string, string>;
      /** 不传 = 不改，null 或空串 = 清空 */
      putawayLocationCode?: string | null;
      extData?: Record<string, unknown>;
    },
  ) =>
    request<{
      skuId: string;
      skuCode: string;
      barcode?: string | null;
      reorderPoint?: number;
      unit?: string | null;
    }>(`/api/skus/${encodeURIComponent(skuCode)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  /** 停用 SKU（A2 软停用）：隐藏 + 退出预警；剩余库存照常可扣，unarchive 可恢复 */
  archiveSku: (skuCode: string) =>
    request<{ skuId: string; skuCode: string; status: string }>(
      `/api/skus/${encodeURIComponent(skuCode)}/archive`,
      { method: 'POST' },
    ),
  /** 恢复已停用的 SKU */
  unarchiveSku: (skuCode: string) =>
    request<{ skuId: string; skuCode: string; status: string }>(
      `/api/skus/${encodeURIComponent(skuCode)}/unarchive`,
      { method: 'POST' },
    ),
  orders,
  /** 单据详情（含行）。场景作业扫单后按单号取行，走这个而不是把整份清单拉到前端过滤。 */
  orderDetail: (orderNo: string) =>
    request<Order>(`/api/orders/${encodeURIComponent(orderNo)}`),
  orderConflicts: () =>
    request<
      {
        eventId: string;
        orderNo: string;
        fromState: string;
        toState: string;
        actualState: string;
        status: string;
      }[]
    >('/api/order-conflicts'),
  acceptConflict: (eventId: string) =>
    request<{ eventId: string; orderNo: string; status: string }>(
      `/api/order-conflicts/${encodeURIComponent(eventId)}/accept`,
      { method: 'POST' },
    ),
  dismissConflict: (eventId: string) =>
    request<{ eventId: string; orderNo: string; status: string }>(
      `/api/order-conflicts/${encodeURIComponent(eventId)}/dismiss`,
      { method: 'POST' },
    ),
  partners,
  createPartner: (body: {
    partnerCode?: string;
    kind: 'supplier' | 'customer';
    name: string;
    contact?: string;
    phone?: string;
    address?: string;
    note?: string;
  }) =>
    request<{ partnerId: string; partnerCode: string; kind: string; name: string }>('/api/partners', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updatePartner: (
    partnerCode: string,
    body: { name?: string; contact?: string; phone?: string; address?: string; note?: string },
  ) =>
    request<{ partnerId: string; partnerCode: string; name: string }>(
      `/api/partners/${encodeURIComponent(partnerCode)}`,
      { method: 'PUT', body: JSON.stringify(body) },
    ),
  /** 拣货单清单（M21）：state 过滤（created/closed/canceled） */
  pickings: (state?: string) =>
    request<Picking[]>(state ? `/api/pickings?state=${state}` : '/api/pickings'),
  createPicking: (body: { orderNos: string[]; note?: string; pickingNo?: string }) =>
    request<{ pickingId: string; pickingNo: string; state: string; lineCount: number }>(
      '/api/pickings',
      { method: 'POST', body: JSON.stringify(body) },
    ),
  pickPickingLine: (
    pickingNo: string,
    body: {
      orderNo: string;
      skuCode: string;
      suggestedBatchNo?: string;
      pickedQty: number;
      locationCode?: string;
      pickedBatchNo?: string;
      /** 一行拆成多桶。在场时覆盖这一行，pickedQty 要等于各桶之和 */
      allocations?: { locationCode?: string; batchNo?: string; quantity: number; lpnCode?: string }[];
      /** 整托拣走这些托盘。不传则按数量自动凑 */
      lpnCodes?: string[];
    },
  ) =>
    request<{ pickingNo: string; lineId: string; pickedQty: number; remainingToPick: number; lpnCodes?: string[] }>(
      `/api/pickings/${encodeURIComponent(pickingNo)}/pick`,
      { method: 'POST', body: JSON.stringify(body) },
    ),
  closePicking: (pickingNo: string) =>
    request<{
      pickingNo: string;
      state: string;
      orders: { orderNo: string; from: string; to: string }[];
    }>(`/api/pickings/${encodeURIComponent(pickingNo)}/close`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  cancelPicking: (pickingNo: string) =>
    request<{ pickingNo: string; state: string }>(`/api/pickings/${encodeURIComponent(pickingNo)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  waves: () => request<WaveSummary[]>('/api/waves'),
  wave: (waveNo: string) => request<WaveDetail>(`/api/waves/${encodeURIComponent(waveNo)}`),
  createWave: (body: { orderNos: string[]; note?: string; waveNo?: string }) =>
    request<{ waveId: string; waveNo: string; state: string; orderNos: string[] }>('/api/waves', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  pickWave: (waveNo: string) =>
    request<{ waveNo: string; state: string; pickingNo: string; orderNos: string[]; lineCount: number }>(
      `/api/waves/${encodeURIComponent(waveNo)}/pick`,
      { method: 'POST', body: JSON.stringify({}) },
    ),
  batches: () => request<BatchSummary[]>('/api/batches'),
  batch: (batchNo: string) => request<BatchDetail>(`/api/batches/${encodeURIComponent(batchNo)}`),
  createBatch: (body: { orderNos: string[]; note?: string; batchNo?: string }) =>
    request<{ batchId: string; batchNo: string; state: string; orderNos: string[]; bins: { binNo: number; orderNo: string }[] }>(
      '/api/batches',
      { method: 'POST', body: JSON.stringify(body) },
    ),
  pickBatch: (batchNo: string) =>
    request<{ batchNo: string; state: string; pickingNo: string; orderNos: string[]; lineCount: number }>(
      `/api/batches/${encodeURIComponent(batchNo)}/pick`,
      { method: 'POST', body: JSON.stringify({}) },
    ),
  cancelBatch: (batchNo: string) =>
    request<{ batchNo: string; state: string; orderNos: string[] }>(
      `/api/batches/${encodeURIComponent(batchNo)}/cancel`,
      { method: 'POST', body: JSON.stringify({}) },
    ),
  cancelWave: (waveNo: string) =>
    request<{ waveNo: string; state: string; orderNos: string[] }>(
      `/api/waves/${encodeURIComponent(waveNo)}/cancel`,
      { method: 'POST', body: JSON.stringify({}) },
    ),
  // ── 运营看板（M21）：五维度各自独立端点 ──
  dashboardOverview: () => request<DashboardOverview>('/api/dashboard/overview'),
  dashboardFlowTrend: (days = 14) =>
    request<FlowTrendPoint[]>(`/api/dashboard/flow-trend?days=${days}`),
  dashboardLocations: () => request<LocationDistribution[]>('/api/dashboard/locations'),
  dashboardOrders: () => request<OrderStateCount[]>('/api/dashboard/orders'),
  dashboardAlerts: () => request<AlertSummary>('/api/dashboard/alerts'),
  dashboardWorkload: () => request<DashboardWorkload>('/api/dashboard/workload'),
  dashboardStock: () => request<DashboardStockFocus>('/api/dashboard/stock'),
  dashboardActivity: (limit = 12) =>
    request<DashboardActivityRow[]>(`/api/dashboard/activity?limit=${limit}`),
  dashboardUrgent: () => request<DashboardUrgentRow[]>('/api/dashboard/urgent'),
  reportCatalog: () => request<ReportCatalog>('/api/reports/catalog'),
  reports: () => request<StoredReport[]>('/api/reports'),
  runReport: (body: ReportRunRequest) =>
    request<ReportRunPage>('/api/reports/run', { method: 'POST', body: JSON.stringify(body) }),
  saveReport: (body: ReportDraft) =>
    request<{ reportId: string; title: string; sectionCount: number }>('/api/reports', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteReport: (reportId: string) =>
    request<{ reportId: string; deleted: boolean }>(`/api/reports/${encodeURIComponent(reportId)}`, {
      method: 'DELETE',
    }),
  /** 补货建议。模块关闭时 400。空数组表示现在没有缺口。 */
  replenishment: () => request<ReplenishmentSuggestion[]>('/api/replenishment'),
  createReplenishment: (body: {
    skuCodes?: string[];
    lines?: { skuCode: string; quantity: number }[];
    partnerCode?: string;
    note?: string;
    orderNo?: string;
  }) =>
    request<{ orderId: string; orderNo: string; state: string; lines: { skuCode: string; quantity: number }[] }>(
      '/api/replenishment',
      { method: 'POST', body: JSON.stringify(body) },
    ),
  /** 原单还能退多少。模块关闭、原单未入账、或原单本身是退货单时 400。 */
  orderReturnable: (orderNo: string) =>
    request<ReturnableView>(`/api/orders/${encodeURIComponent(orderNo)}/returnable`),
  createOrder: (body: {
    direction: 'in' | 'out';
    lines: {
      skuCode: string;
      /** 数量按 unit 计：unit 缺省/等于基本单位 = 基本单位数量；填包装单位 = 包装数量（服务端换算） */
      quantity: number;
      /** 录入单位：取 SKU.packages 之一的 unit，或基本单位 */
      unit?: string;
      locationCode?: string;
      batchNo?: string;
      batchExpiryDate?: string;
      serials?: string[];
      /** 基本单位单价。不传则服务端按方向带价；null = 这行不标价 */
      unitPrice?: number | null;
    }[];
    /** 单据号（可选，缺省由服务端生成）。导入时用来把多行并成一张单 */
    orderNo?: string;
    /** 往来单位编码（M21）：入库单=供应商 / 出库单=客户 */
    partnerCode?: string;
    /** 原单号（module.return）。客退填出库单号，退供填入库单号 */
    returnOf?: string;
    /** 到货预报（module.asn）。true = 入库单先停在已预报，收货才加库存 */
    asn?: boolean;
    /** 预计到货日 YYYY-MM-DD，仅和 asn 一起用 */
    expectedAt?: string;
    note?: string;
    /** 货主编码。多货主开着时必填 */
    ownerCode?: string;
  }) =>
    request<{ orderId: string; orderNo: string; state: string }>('/api/orders', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  /** 修订单据内容。只传要改的字段；服务端按状态拒绝已经入账或已结束的字段。 */
  reviseOrder: (
    orderNo: string,
    body: {
      note?: string | null;
      partnerCode?: string | null;
      expectedAt?: string | null;
      lines?: {
        skuCode: string;
        /** 同 createOrder：unit 填包装单位时 quantity 是包装数量 */
        quantity: number;
        unit?: string;
        locationCode?: string;
        batchNo?: string;
        batchExpiryDate?: string;
        serials?: string[];
        /** 基本单位单价。不传则服务端按方向重新带价；null = 这行不标价 */
        unitPrice?: number | null;
      }[];
    },
  ) =>
    request<{ orderNo: string; state: string }>(`/api/orders/${encodeURIComponent(orderNo)}/revise`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  transitionOrder: (
    orderNo: string,
    to: string,
    lines?: { skuCode: string; quantity: number; locationCode?: string; batchNo?: string }[],
    qc?: { qcResult?: 'pass' | 'concession' | 'fail'; qcNote?: string },
  ) =>
    request<{ orderNo: string; from: string; to: string }>(`/api/orders/${orderNo}/transition`, {
      method: 'POST',
      body: JSON.stringify({
        to,
        ...(lines ? { lines } : {}),
        ...(qc?.qcResult ? { qcResult: qc.qcResult } : {}),
        ...(qc?.qcNote ? { qcNote: qc.qcNote } : {}),
      }),
    }),
  /** 上架确认与归位（M21）：targets 缺省 = 纯确认不动库存 */
  putawayOrder: (
    orderNo: string,
    targets?: {
      skuCode: string;
      fromLocationCode?: string;
      batchNo?: string;
      toLocationCode: string;
      quantity?: number;
    }[],
  ) =>
    request<{
      orderNo: string;
      from: string;
      to: string;
      movedLines?: {
        skuCode: string;
        batchNo: string;
        fromLocationCode: string;
        toLocationCode: string;
        quantity: number;
      }[];
      warning?: string;
      suggestions?: {
        skuCode: string;
        fromLocationCode: string;
        batchNo: string;
        toLocationCode: string;
        quantity: number;
        rule: string;
      }[];
    }>(`/api/orders/${orderNo}/putaway`, {
      method: 'POST',
      body: JSON.stringify({ targets }),
    }),
  inventory,
  /** 库存分桶明细（SKU×库位×批次）——Excel 导出用 */
  inventoryBuckets: () => request<InventoryBucketRow[]>('/api/inventory/buckets'),
  /** 按视角看实物余量。limit 必填。未分仓用 unassigned，不与 warehouseCode 同时传。 */
  inventorySlices: (query: {
    view: InventorySliceView;
    q?: string;
    locationCode?: string;
    batchNo?: string;
    warehouseCode?: string;
    unassigned?: boolean;
    ownerCode?: string;
    limit: number;
    offset?: number;
  }) => {
    const params = new URLSearchParams();
    params.set('view', query.view);
    if (query.q) params.set('q', query.q);
    if (query.locationCode) params.set('locationCode', query.locationCode);
    if (query.batchNo) params.set('batchNo', query.batchNo);
    if (query.unassigned) params.set('unassigned', '1');
    else if (query.warehouseCode) params.set('warehouseCode', query.warehouseCode);
    if (query.ownerCode) params.set('ownerCode', query.ownerCode);
    writePage(params, query);
    return request<InventorySlicePage>(`/api/inventory/slices?${params.toString()}`);
  },
  /** 库存流水（导出/对账）——limit 上限 5000，skuCode 可选过滤 */
  ledger: (query?: { limit?: number; skuCode?: string }) => {
    const p = new URLSearchParams();
    if (query?.limit) p.set('limit', String(query.limit));
    if (query?.skuCode) p.set('skuCode', query.skuCode);
    const qs = p.toString();
    return request<LedgerRow[]>(`/api/inventory/ledger${qs ? `?${qs}` : ''}`);
  },
  /** 效期看板（M14）：全仓批次分层清单（读直查投影，切页挂载即刷新） */
  expiryBoard: () => request<ExpiryBoard>('/api/inventory/expiry'),
  putawayPlan: (orderNo: string) =>
    request<{
      orderNo: string;
      directed: boolean;
      suggestions: {
        skuCode: string;
        fromLocationCode: string;
        batchNo: string;
        toLocationCode: string;
        quantity: number;
        rule: string;
      }[];
    }>(`/api/orders/${encodeURIComponent(orderNo)}/putaway-plan`),
  adjustInventory: (body: {
    skuCode: string;
    delta: number;
    reason?: string;
    serials?: string[];
    ownerCode?: string;
    locationCode?: string;
    batchNo?: string;
    batchExpiryDate?: string;
  }) =>
    request<{ skuCode: string; quantity: number }>('/api/inventory/adjust', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  /** 移库：同批次跨库位转移（module.scenario 移库场景的确认口），产生一对 transfer 流水 */
  moveInventory: (body: {
    skuCode: string;
    quantity: number;
    fromLocationCode?: string;
    toLocationCode?: string;
    batchNo?: string;
    serials?: string[];
  }) =>
    request<{ skuCode: string; fromLocationCode: string; toLocationCode: string; batchNo: string; quantity: number }>(
      '/api/inventory/move',
      { method: 'POST', body: JSON.stringify(body) },
    ),
  /** 活动冻结清单；skuCode 过滤（未知编码 → 空清单） */
  holds: (skuCode?: string) =>
    request<Hold[]>(skuCode ? `/api/holds?skuCode=${encodeURIComponent(skuCode)}` : '/api/holds'),
  createHold: (body: { skuCode: string; quantity: number; reason?: string; ownerCode?: string }) =>
    request<{ holdId: string; skuCode: string; quantity: number; total: number; held: number; available: number }>(
      '/api/holds',
      { method: 'POST', body: JSON.stringify(body) },
    ),
  releaseHold: (holdId: string) =>
    request<{ holdId: string; skuCode: string; quantity: number; total: number; held: number; available: number }>(
      `/api/holds/${encodeURIComponent(holdId)}/release`,
      { method: 'POST' },
    ),
  locations,
  createLocation: (body: {
    locationCode?: string;
    name?: string;
    warehouseCode?: string;
    zoneCode?: string;
    capacity?: number;
  }) =>
    request<{ locationId: string; locationCode: string; name: string; capacity?: number }>('/api/locations', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  /** 编辑库位：改名；多仓开启时还可以用 warehouseCode 划仓（空字符串表示划出）。capacity 传 null 清空 */
  updateLocation: (
    locationCode: string,
    body: { name?: string; warehouseCode?: string; zoneCode?: string; capacity?: number | null },
  ) =>
    request<{ locationId: string; locationCode: string; name: string }>(
      `/api/locations/${encodeURIComponent(locationCode)}`,
      { method: 'PUT', body: JSON.stringify(body) },
    ),
  warehouses: () => request<Warehouse[]>('/api/warehouses'),
  createWarehouse: (body: { warehouseCode?: string; name?: string }) =>
    request<{ warehouseId: string; warehouseCode: string; name: string }>('/api/warehouses', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateWarehouse: (warehouseCode: string, body: { name?: string }) =>
    request<{ warehouseId: string; warehouseCode: string; name: string }>(
      `/api/warehouses/${encodeURIComponent(warehouseCode)}`,
      { method: 'PUT', body: JSON.stringify(body) },
    ),
  warehouseStock: (warehouseCode: string) =>
    request<WarehouseStock>(`/api/warehouses/${encodeURIComponent(warehouseCode)}/stock`),
  owners: () => request<Owner[]>('/api/owners'),
  createOwner: (body: { ownerCode?: string; name?: string; note?: string }) =>
    request<{ ownerId: string; ownerCode: string; name: string; status: string }>('/api/owners', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateOwner: (ownerCode: string, body: { name?: string; note?: string }) =>
    request<{ ownerId: string; ownerCode: string; name: string; note: string | null; status: string }>(
      `/api/owners/${encodeURIComponent(ownerCode)}`,
      { method: 'PUT', body: JSON.stringify(body) },
    ),
  archiveOwner: (ownerCode: string, archived = true) =>
    request<{ ownerId: string; ownerCode: string; status: string }>(
      `/api/owners/${encodeURIComponent(ownerCode)}/archive`,
      { method: 'POST', body: JSON.stringify({ archived }) },
    ),
  assignOwner: (body: {
    skuCode: string;
    quantity: number;
    toOwnerCode: string;
    fromOwnerCode?: string;
    locationCode?: string;
    batchNo?: string;
  }) =>
    request<{ skuCode: string; quantity: number; toOwnerCode: string; balance: number }>('/api/owners/assign', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  carriers: () => request<Carrier[]>('/api/carriers'),
  createCarrier: (body: {
    carrierCode: string;
    name: string;
    serviceType: 'express' | 'line' | 'pickup';
    settlement?: string;
    contact?: string;
    phone?: string;
    note?: string;
  }) =>
    request<{ carrierId: string; carrierCode: string; name: string; serviceType: string }>('/api/carriers', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateCarrier: (
    carrierCode: string,
    body: { name?: string; settlement?: string; contact?: string; phone?: string; note?: string },
  ) =>
    request<Carrier>(`/api/carriers/${encodeURIComponent(carrierCode)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  shipments: (query?: { orderNo?: string; waybillNo?: string; carrierCode?: string }) => {
    const params = new URLSearchParams();
    if (query?.orderNo) params.set('orderNo', query.orderNo);
    if (query?.waybillNo) params.set('waybillNo', query.waybillNo);
    if (query?.carrierCode) params.set('carrierCode', query.carrierCode);
    const qs = params.toString();
    return request<Shipment[]>(qs ? `/api/shipments?${qs}` : '/api/shipments');
  },
  assignShipment: (body: {
    orderNo: string;
    carrierCode?: string;
    waybillNo?: string;
    packageCount?: number;
    grossWeight?: number;
  }) => request<Shipment>('/api/shipments/assign', { method: 'POST', body: JSON.stringify(body) }),
  shipShipment: (body: {
    orderNo: string;
    carrierCode?: string;
    waybillNo?: string;
    packageCount?: number;
    grossWeight?: number;
  }) => request<Shipment>('/api/shipments/ship', { method: 'POST', body: JSON.stringify(body) }),
  trackShipment: (body: { orderNo: string; node: 'picked_up' | 'in_transit' | 'signed'; note?: string }) =>
    request<Shipment>('/api/shipments/track', { method: 'POST', body: JSON.stringify(body) }),
  releaseCheck: (body: { orderNo?: string } = {}) =>
    request<{ orders: ReleaseOrderView[] }>('/api/releases/check', { method: 'POST', body: JSON.stringify(body) }),
  releaseRun: (body: { orderNo?: string } = {}) =>
    request<ReleaseRunResult>('/api/releases/run', { method: 'POST', body: JSON.stringify(body) }),
  gs1Parse: (body: { barcode: string }) =>
    request<Gs1ParseResult>('/api/gs1/parse', { method: 'POST', body: JSON.stringify(body) }),
  gs1Bind: (body: { skuCode: string; gtin: string; qtyPerCode?: number }) =>
    request<{ gtinId: string; skuCode: string; gtin: string; qtyPerCode: number }>('/api/gs1/bind', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  packagingSet: (body: { skuCode: string; levels: PackagingLevelInput[] }) =>
    request<{ skuCode: string; levels: SkuPackLevel[] }>('/api/packaging/set', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  packagingCartons: () => request<Carton[]>('/api/packaging/cartons'),
  packagingSaveCartons: (body: { cartons: CartonInput[] }) =>
    request<{ cartons: Carton[] }>('/api/packaging/cartons', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  packagingSuggest: (body: { lines: { skuCode: string; quantity: number }[] }) =>
    request<CartonSuggestion>('/api/packaging/suggest', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  zones: () => request<Zone[]>('/api/zones'),
  createZone: (body: { zoneCode?: string; name?: string; kind: string; warehouseCode?: string }) =>
    request<{ zoneId: string; zoneCode: string; name: string; kind: string }>('/api/zones', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateZone: (zoneCode: string, body: { name?: string; kind?: string; warehouseCode?: string }) =>
    request<{ zoneId: string; zoneCode: string; name: string; kind: string }>(
      `/api/zones/${encodeURIComponent(zoneCode)}`,
      { method: 'PUT', body: JSON.stringify(body) },
    ),
  serials: (query?: { skuCode?: string; locationCode?: string; status?: string }) => {
    const params = new URLSearchParams();
    if (query?.skuCode) params.set('skuCode', query.skuCode);
    if (query?.locationCode) params.set('locationCode', query.locationCode);
    if (query?.status) params.set('status', query.status);
    const qs = params.toString();
    return request<SerialRow[]>(`/api/serials${qs ? `?${qs}` : ''}`);
  },
  serial: (serialNo: string) => request<SerialRow>(`/api/serials/${encodeURIComponent(serialNo)}`),
  lpns: () => request<LpnRow[]>('/api/lpns'),
  createLpn: (body: { lpnCode?: string; locationCode?: string }) =>
    request<{ lpnId: string; lpnCode: string; locationCode: string }>('/api/lpns', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  packLpn: (lpnCode: string, body: { skuCode: string; quantity: number; batchNo?: string; serials?: string[] }) =>
    request<{ lpnCode: string; skuCode: string; batchNo: string; quantity: number }>(
      `/api/lpns/${encodeURIComponent(lpnCode)}/pack`,
      { method: 'POST', body: JSON.stringify(body) },
    ),
  unpackLpn: (lpnCode: string, body: { skuCode: string; quantity: number; batchNo?: string; serials?: string[] }) =>
    request<{ lpnCode: string; skuCode: string; batchNo: string; quantity: number }>(
      `/api/lpns/${encodeURIComponent(lpnCode)}/unpack`,
      { method: 'POST', body: JSON.stringify(body) },
    ),
  moveLpn: (lpnCode: string, body: { toLocationCode: string }) =>
    request<{ lpnCode: string; from: string; to: string; lines: LpnStockLine[] }>(
      `/api/lpns/${encodeURIComponent(lpnCode)}/move`,
      { method: 'POST', body: JSON.stringify(body) },
    ),
  lpnStock: (lpnCode: string) => request<LpnStock>(`/api/lpns/${encodeURIComponent(lpnCode)}/stock`),
  stocktakes: () => request<Stocktake[]>('/api/stocktakes'),
  stocktakeDetail: (no: string) =>
    request<StocktakeDetail>(`/api/stocktakes/${encodeURIComponent(no)}`),
  createStocktake: (body: { locationCodes?: string[]; note?: string; stocktakeNo?: string }) =>
    request<{ stocktakeId: string; stocktakeNo: string; state: string; lineCount: number }>(
      '/api/stocktakes',
      { method: 'POST', body: JSON.stringify(body) },
    ),
  countStocktake: (
    no: string,
    body: { skuCode: string; locationCode?: string; batchNo?: string; countedQty: number },
  ) =>
    request<{ countedQty: number; expectedQty: number; bookQty: number }>(
      `/api/stocktakes/${encodeURIComponent(no)}/count`,
      { method: 'POST', body: JSON.stringify(body) },
    ),
  closeStocktake: (no: string) =>
    request<StocktakeCloseResult>(`/api/stocktakes/${encodeURIComponent(no)}/close`, {
      method: 'POST',
    }),
  cancelStocktake: (no: string) =>
    request<{ stocktakeNo: string; state: string }>(
      `/api/stocktakes/${encodeURIComponent(no)}/cancel`,
      { method: 'POST' },
    ),
  // ── 调拨（清单 / 创建 / 明细 / 发货 / 收货 / 取消；写操作经工具总线）──
  transfers: () => request<Transfer[]>('/api/transfers'),
  transferDetail: (no: string) => request<TransferDetail>(`/api/transfers/${encodeURIComponent(no)}`),
  createTransfer: (body: {
    lines: {
      skuCode: string;
      fromLocationCode?: string;
      toLocationCode?: string;
      batchNo?: string;
      quantity: number;
      serials?: string[];
    }[];
    fromWarehouseCode?: string;
    toWarehouseCode?: string;
    transferNo?: string;
    note?: string;
  }) =>
    request<{ transferId: string; transferNo: string; state: string; lineCount: number }>(
      '/api/transfers',
      { method: 'POST', body: JSON.stringify(body) },
    ),
  shipTransfer: (no: string) =>
    request<{ transferNo: string; state: string; shippedLines: number }>(
      `/api/transfers/${encodeURIComponent(no)}/ship`,
      { method: 'POST' },
    ),
  receiveTransfer: (no: string) =>
    request<{ transferNo: string; state: string; receivedLines: number }>(
      `/api/transfers/${encodeURIComponent(no)}/receive`,
      { method: 'POST' },
    ),
  cancelTransfer: (no: string) =>
    request<{ transferNo: string; state: string }>(
      `/api/transfers/${encodeURIComponent(no)}/cancel`,
      { method: 'POST' },
    ),
  // ── 报损（清单 / 创建 / 明细 / 确认 / 取消）──
  scraps: () => request<Scrap[]>('/api/scraps'),
  scrapDetail: (no: string) => request<ScrapDetail>(`/api/scraps/${encodeURIComponent(no)}`),
  createScrap: (body: {
    lines: { skuCode: string; locationCode?: string; batchNo?: string; quantity: number; serials?: string[] }[];
    scrapNo?: string;
    note?: string;
  }) =>
    request<{ scrapId: string; scrapNo: string; state: string; lineCount: number }>('/api/scraps', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  confirmScrap: (no: string) =>
    request<{ scrapNo: string; state: string; scrappedLines: number }>(
      `/api/scraps/${encodeURIComponent(no)}/confirm`,
      { method: 'POST' },
    ),
  cancelScrap: (no: string) =>
    request<{ scrapNo: string; state: string }>(`/api/scraps/${encodeURIComponent(no)}/cancel`, {
      method: 'POST',
    }),
};

function writePage(params: URLSearchParams, page?: { limit?: number; offset?: number }): void {
  if (page?.limit == null) return;
  params.set('limit', String(page.limit));
  if (page.offset) params.set('offset', String(page.offset));
}

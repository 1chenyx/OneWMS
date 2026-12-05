import { CoreError } from '@one/core';
import { ZONE_USE_LABEL, zoneKindLabel, zoneKindUseText, type ZoneUse } from './zone-kinds.js';

/**
 * 领域错误（@one/wms）。
 * 全部继承内核 CoreError——code 机器可读，UI / AI 工具层用同一套识别逻辑。
 * 工具 handler 抛出的业务拒绝 = DESIGN.md §4.2「规则即护栏」的墙。
 */

/** SKU 编码已存在（业务键唯一） */
export class SkuAlreadyExistsError extends CoreError {
  constructor(skuCode: string) {
    super('WMS_SKU_EXISTS', `SKU 编码已存在: ${skuCode}`);
  }
}

/** SKU 不存在 */
export class SkuNotFoundError extends CoreError {
  constructor(skuCode: string) {
    super('WMS_SKU_NOT_FOUND', `SKU 不存在: ${skuCode}`);
  }
}

/** SKU 条码已被其他 SKU 占用（M18：同库条码唯一——扫码识读不允许二义） */
export class SkuBarcodeExistsError extends CoreError {
  constructor(barcode: string, skuCode: string) {
    super('WMS_SKU_BARCODE_EXISTS', `条码 ${barcode} 已被 SKU ${skuCode} 使用`);
  }
}

/** 单据号已存在 */
export class OrderAlreadyExistsError extends CoreError {
  constructor(orderNo: string) {
    super('WMS_ORDER_EXISTS', `单据号已存在: ${orderNo}`);
  }
}

/** 库位编码已存在（业务键唯一，M10） */
export class LocationAlreadyExistsError extends CoreError {
  constructor(locationCode: string) {
    super('WMS_LOCATION_EXISTS', `库位编码已存在: ${locationCode}`);
  }
}

/** 库位不存在（M10） */
export class LocationNotFoundError extends CoreError {
  constructor(locationCode: string) {
    super('WMS_LOCATION_NOT_FOUND', `库位不存在: ${locationCode}`);
  }
}

// ── 多仓（module.warehouse）─────────────────────────

/** 模块关闭时拒绝新建仓库，也拒绝把库位划进仓库。 */
export class WarehouseDisabledError extends CoreError {
  constructor() {
    super(
      'WMS_WAREHOUSE_DISABLED',
      '多仓已关闭（module.warehouse）。请去掉仓库参数，或在设置里重新启用该模块。',
    );
  }
}

/** 仓库编码已存在 */
export class WarehouseAlreadyExistsError extends CoreError {
  constructor(warehouseCode: string) {
    super('WMS_WAREHOUSE_EXISTS', `仓库编码已存在: ${warehouseCode}`);
  }
}

/** 仓库不存在 */
export class WarehouseNotFoundError extends CoreError {
  constructor(warehouseCode: string) {
    super('WMS_WAREHOUSE_NOT_FOUND', `仓库不存在: ${warehouseCode}`);
  }
}

/** 多货主已关闭 */
export class OwnerDisabledError extends CoreError {
  constructor() {
    super('WMS_OWNER_DISABLED', '多货主已关闭（module.owner）。历史库存还在；请在模块里重新启用后再指定货主。');
  }
}

/** 多货主开着，但这次没写货主 */
export class OwnerRequiredError extends CoreError {
  constructor() {
    super('WMS_OWNER_REQUIRED', '多货主已开启，要指定货主。');
  }
}

/** 货主编码已存在 */
export class OwnerAlreadyExistsError extends CoreError {
  constructor(ownerCode: string) {
    super('WMS_OWNER_EXISTS', `货主编码已存在: ${ownerCode}`);
  }
}

/** 货主不存在 */
export class OwnerNotFoundError extends CoreError {
  constructor(ownerCode: string) {
    super('WMS_OWNER_NOT_FOUND', `货主不存在: ${ownerCode}`);
  }
}

/** 货主已归档 */
export class OwnerArchivedError extends CoreError {
  constructor(ownerCode: string) {
    super('WMS_OWNER_ARCHIVED', `货主已归档: ${ownerCode}`);
  }
}

/** 定向上架开着，手填的库位和系统建议不一致 */
export class PutawayDirectedError extends CoreError {
  constructor(orderNo: string, skuCode: string, expected: string, given: string) {
    super(
      'WMS_PUTAWAY_DIRECTED',
      `入库单 ${orderNo} 的 ${skuCode} 必须上到系统指定的库位 ${expected}，不能改成 ${given}`,
    );
  }
}

/** 定向上架开着，但没有库位能接这桶货 */
export class PutawayNoSlotError extends CoreError {
  constructor(orderNo: string, skuCode: string, fromLocationCode: string, batchNo: string) {
    super(
      'WMS_PUTAWAY_NO_SLOT',
      `入库单 ${orderNo} 的 ${skuCode}@${fromLocationCode}/${batchNo} 没有匹配的上架库位`,
    );
  }
}

/** 承运商模块已关闭 */
export class CarrierDisabledError extends CoreError {
  constructor() {
    super(
      'WMS_CARRIER_DISABLED',
      '承运商已关闭（module.carrier）。历史运单还在；请在模块里重新启用后再登记。',
    );
  }
}

/** 承运商编码已存在 */
export class CarrierAlreadyExistsError extends CoreError {
  constructor(carrierCode: string) {
    super('WMS_CARRIER_EXISTS', `承运商编码已存在: ${carrierCode}`);
  }
}

/** 承运商不存在 */
export class CarrierNotFoundError extends CoreError {
  constructor(carrierCode: string) {
    super('WMS_CARRIER_NOT_FOUND', `承运商不存在: ${carrierCode}`);
  }
}

/** 服务类型不是快递、专线或自提 */
export class CarrierServiceTypeError extends CoreError {
  constructor() {
    super('WMS_CARRIER_SERVICE', '服务类型要是快递、专线或自提');
  }
}

/** 这张单不能登记承运商 */
export class CarrierOrderError extends CoreError {
  constructor(message: string) {
    super('WMS_CARRIER_ORDER', message);
  }
}

/** 发货登记开了必填，但承运商或运单号还空着 */
export class CarrierRequiredError extends CoreError {
  constructor() {
    super('WMS_CARRIER_REQUIRED', '发货登记要填写承运商和运单号');
  }
}

/** 还没有运单，不能补轨迹 */
export class ShipmentNotFoundError extends CoreError {
  constructor(orderNo: string) {
    super('WMS_SHIPMENT_NOT_FOUND', `出库单 ${orderNo} 还没有运单，先登记再补轨迹`);
  }
}

// ── 库区（module.zone）─────────────────────────────

/** 库区模块已关闭 */
export class ZoneDisabledError extends CoreError {
  constructor() {
    super(
      'WMS_ZONE_DISABLED',
      '库区已关闭（module.zone）。请去掉库区参数，或在设置里重新启用该模块。',
    );
  }
}

/** 库区编码已存在 */
export class ZoneAlreadyExistsError extends CoreError {
  constructor(zoneCode: string) {
    super('WMS_ZONE_EXISTS', `库区编码已存在: ${zoneCode}`);
  }
}

/** 库区不存在 */
export class ZoneNotFoundError extends CoreError {
  constructor(zoneCode: string) {
    super('WMS_ZONE_NOT_FOUND', `库区不存在: ${zoneCode}`);
  }
}

/** 分类不在词表里 */
export class ZoneKindError extends CoreError {
  constructor(kind: string) {
    super(
      'WMS_ZONE_KIND',
      kind
        ? `库区分类不对: ${kind}。可用 receiving 收货区、qc 质检区、storage 存货区、picking 拣货区、staging 暂存区、shipping 发货区、return 退货区、defective 不良品区。`
        : '请选择库区分类。',
    );
  }
}

/** 库位的仓库和库区的仓库不一致 */
export class ZoneWarehouseMismatchError extends CoreError {
  constructor(zoneCode: string, warehouseCode: string | null) {
    const where = warehouseCode ? `仓库 ${warehouseCode}` : '未分仓';
    super(
      'WMS_ZONE_WAREHOUSE',
      `库区 ${zoneCode} 属于${where}，和库位的仓库对不上。请改成同一个仓库，或先把库位划出库区。`,
    );
  }
}

/** 库区里还有库位，不能改它的仓库 */
export class ZoneOccupiedError extends CoreError {
  constructor(zoneCode: string, locationCount: number) {
    super(
      'WMS_ZONE_OCCUPIED',
      `库区 ${zoneCode} 里还有 ${locationCount} 个库位，不能改所属仓库。先把这些库位划走。`,
    );
  }
}

/** 这个库区不能做这一步。未分区不会抛。 */
export class ZoneUseError extends CoreError {
  constructor(locationCode: string, zoneCode: string, kind: string, use: ZoneUse) {
    super(
      'WMS_ZONE_USE',
      `库位 ${locationCode} 在${zoneKindLabel(kind)} ${zoneCode}。${zoneKindUseText(kind)}，不能在这里${ZONE_USE_LABEL[use]}。`,
    );
  }
}

/** 这个分类没有在当前工作区启用。 */
export class ZoneKindDisabledError extends CoreError {
  constructor(kind: string) {
    super(
      'WMS_ZONE_KIND_OFF',
      `${zoneKindLabel(kind)}没有启用。到规则页打开这个分类，或让配置助手改 /modules/module.zone/settings/enabledKinds。`,
    );
  }
}

/** 模块关闭时拒绝序列号参数。 */
export class SerialDisabledError extends CoreError {
  constructor() {
    super(
      'WMS_SERIAL_DISABLED',
      '序列号已关闭（module.serial）。请去掉序列号参数，或在设置里重新启用该模块。',
    );
  }
}

/** 价格模块关闭时还在写成本价、售价或单价。 */
export class PriceDisabledError extends CoreError {
  constructor() {
    super(
      'WMS_PRICE_DISABLED',
      '价格已关闭（module.price）。请去掉成本价、售价或单价，或在设置里重新启用该模块。',
    );
  }
}

/** 价格不是 0 到上限之间的有限数字。 */
export class PriceInvalidError extends CoreError {
  constructor(label: string) {
    super('WMS_PRICE_INVALID', `${label}必须是 0 到 1000000000 之间的数字`);
  }
}

/** 按序列号管理的商品，这次数量变动没有写序列号。 */
export class SerialRequiredError extends CoreError {
  constructor(skuCode: string) {
    super('WMS_SERIAL_REQUIRED', `SKU ${skuCode} 按序列号管理，请写上每一件的序列号`);
  }
}

/** 没按序列号管理的商品却带了序列号。 */
export class SerialNotTrackedError extends CoreError {
  constructor(skuCode: string) {
    super('WMS_SERIAL_NOT_TRACKED', `SKU ${skuCode} 不按序列号管理，请去掉序列号`);
  }
}

/** 件数和序列号个数对不上。 */
export class SerialCountError extends CoreError {
  constructor(skuCode: string, quantity: number, count: number) {
    super(
      'WMS_SERIAL_COUNT',
      `SKU ${skuCode} 的数量 ${quantity} 和序列号个数 ${count} 不一致。一个序列号对应一件`,
    );
  }
}

/** 要出库或移动的序列号不在这个库位批次上。 */
export class SerialNotFoundError extends CoreError {
  constructor(serialNo: string) {
    super('WMS_SERIAL_NOT_FOUND', `序列号不在库或不在这个库位批次: ${serialNo}`);
  }
}

/** 序列号已经在库，不能再入库。 */
export class SerialAlreadyInStockError extends CoreError {
  constructor(serialNo: string) {
    super('WMS_SERIAL_IN_STOCK', `序列号已在库: ${serialNo}`);
  }
}

/** 同一次提交里序列号重复。 */
export class SerialDuplicateError extends CoreError {
  constructor(serialNo: string) {
    super('WMS_SERIAL_DUPLICATE', `序列号重复: ${serialNo}`);
  }
}

/** 序列号和当前操作对不上：已有库存才启用、盘点改数、被单据占用、在托盘上。 */
export class SerialStockError extends CoreError {
  constructor(message: string) {
    super('WMS_SERIAL_STOCK', message);
  }
}

/** 模块关闭时拒绝托盘操作。 */
export class LpnDisabledError extends CoreError {
  constructor() {
    super('WMS_LPN_DISABLED', '托盘已关闭（module.lpn）。请去掉托盘操作，或在设置里重新启用该模块。');
  }
}

/** 托盘编码已存在 */
export class LpnAlreadyExistsError extends CoreError {
  constructor(lpnCode: string) {
    super('WMS_LPN_EXISTS', `托盘编码已存在: ${lpnCode}`);
  }
}

/** 托盘不存在 */
export class LpnNotFoundError extends CoreError {
  constructor(lpnCode: string) {
    super('WMS_LPN_NOT_FOUND', `托盘不存在: ${lpnCode}`);
  }
}

/** 要动的数量里有一部分已经装在托盘上。 */
export class LpnPackedError extends CoreError {
  constructor(label: string, take: number, loose: number) {
    super(
      'WMS_LPN_PACKED',
      `${label} 可动数量只有 ${loose}，这次要动 ${take}。已装托盘的货请按整托拣出、整托移动，或先卸下`,
    );
  }
}

/** 按托拣货没有整托带走：件数对不上、托被别人占了、或关单前托上的货变了。 */
export class LpnPickError extends CoreError {
  constructor(message: string) {
    super('WMS_LPN_PICK', message);
  }
}

/** 批次效期不一致（M11：同 SKU 同批次首个非空效期登记后，后继流水必须一致） */
export class BatchExpiryMismatchError extends CoreError {
  constructor(skuCode: string, batchNo: string, known: string, given: string) {
    super(
      'WMS_BATCH_EXPIRY_MISMATCH',
      `SKU ${skuCode} 批次 ${batchNo} 效期不一致：已登记 ${known}，本次声明 ${given}`,
    );
  }
}

/**
 * 批次分配失败（M12）：出库行走分配策略时，行库位内全部批次桶合计余量不足。
 * 区别于 InsufficientStockError（指定桶不足）：这是「策略扫遍全库位仍凑不齐」。
 */
export class AllocationInsufficientError extends CoreError {
  constructor(skuCode: string, locationCode: string, requested: number, available: number) {
    super(
      'WMS_ALLOCATION_INSUFFICIENT',
      `SKU ${skuCode} 在库位 ${locationCode} 各批次合计余量不足：需 ${requested}，仅有 ${available}`,
    );
  }
}

/**
 * 过期批次出库拦截（M13）：settings.blockExpiredOutbound 开启后，单据出库
 * （拣货预检/发货扣减）遇到效期早于今日的批次即拒绝——今天到期 = 临期可出。
 * 效期以流水中该批次首个非空登记为准（expiryOfBatch 同源）。
 */
export class ExpiredBatchError extends CoreError {
  constructor(skuCode: string, batchNo: string, expiry: string) {
    super('WMS_BATCH_EXPIRED', `SKU ${skuCode} 批次 ${batchNo} 已于 ${expiry} 过期，拒绝出库`);
  }
}

/** 单据不存在 */
export class OrderNotFoundError extends CoreError {
  constructor(orderNo: string) {
    super('WMS_ORDER_NOT_FOUND', `单据不存在: ${orderNo}`);
  }
}

/** 修订碰到了已经入账、已结束，或这张单当前不允许的字段 */
export class OrderReviseRejectedError extends CoreError {
  constructor(message: string) {
    super('WMS_ORDER_REVISE_REJECTED', message);
  }
}

/** 状态机非法转移（命令侧拒绝——工具校验的第一道墙） */
export class InvalidTransitionError extends CoreError {
  constructor(direction: string, from: string, to: string, legal: readonly string[]) {
    super(
      'WMS_INVALID_TRANSITION',
      `${direction === 'in' ? '入库' : '出库'}单不允许 ${from} → ${to}；合法后继: ${
        legal.length ? legal.join(', ') : '（终态）'
      }`,
    );
  }
}

/** 方向对应的流程定义缺失（M8：配置是唯一行为权威，缺配置不静默回退硬编码表） */
export class WorkflowNotFoundError extends CoreError {
  constructor(direction: string) {
    super(
      'WMS_WORKFLOW_NOT_FOUND',
      `${direction === 'in' ? '入库' : '出库'}单的流程定义（workflows.${
        direction === 'in' ? 'inbound' : 'outbound'
      }）不存在——请经配置确认通道恢复流程定义后再流转`,
    );
  }
}

/** 库存不足（负库存防线——DESIGN.md §7.2 对抗型冲突的 v1 默认规则） */
export class InsufficientStockError extends CoreError {
  constructor(skuCode: string, requested: number, available: number) {
    super(
      'WMS_INSUFFICIENT_STOCK',
      `SKU ${skuCode} 库存不足：需出库 ${Math.abs(requested)}，当前余量 ${available}`,
    );
  }
}

// ── 冻结（M19）───────────────────────────────────────

/**
 * 冻结量不可出库（M19）：单据出库撞上活动冻结——SKU 级可用量 =
 * 全库位合计余量 − 冻结合计。只拦单据出库（对齐 M13 过期拦截先例：
 * 库存调整/移库/盘点修正是物理修正通道，不拦）。
 */
export class StockHeldError extends CoreError {
  constructor(skuCode: string, requested: number, total: number, held: number) {
    super(
      'WMS_STOCK_HELD',
      `SKU ${skuCode} 可用量不足：余量 ${total}，冻结 ${held}，可用 ${total - held}，需出库 ${requested}`,
    );
  }
}

/**
 * 其他出库单已占用（module.reservation）。只拦单据出库。
 * 占用方自己的发货不撞这条；手工调整、移库、盘点也不看占用。
 */
export class StockReservedError extends CoreError {
  constructor(label: string, requested: number, onHand: number, reserved: number, held = 0) {
    const free = onHand - held - reserved;
    super(
      'WMS_STOCK_RESERVED',
      `SKU ${label} 已被其他出库单占用：余量 ${onHand}，冻结 ${held}，占用 ${reserved}，可再出库 ${free}，需出库 ${requested}`,
    );
  }
}

/** 冻结量超过账面余量（M19：已冻结合计 + 本次 ≤ 全库位合计余量，fail-fast 挡荒谬冻结） */
export class HoldExceedsStockError extends CoreError {
  constructor(skuCode: string, quantity: number, total: number, held: number) {
    super(
      'WMS_HOLD_EXCEEDS_STOCK',
      `SKU ${skuCode} 冻结超量：余量 ${total}，已冻结 ${held}，再冻 ${quantity} 超出账面`,
    );
  }
}

/** 冲突队列里没有这条事件 */
export class OrderConflictNotFoundError extends CoreError {
  constructor(eventId: string) {
    super('WMS_CONFLICT_NOT_FOUND', `状态冲突不存在: ${eventId}`);
  }
}

/** 冲突已经接受或驳回 */
export class OrderConflictClosedError extends CoreError {
  constructor(eventId: string) {
    super('WMS_CONFLICT_CLOSED', `状态冲突已裁决: ${eventId}`);
  }
}

/** 冻结单不存在（M19：活动冻结里找不到该 holdId——从未创建或已释放） */
export class HoldNotFoundError extends CoreError {
  constructor(holdId: string) {
    super('WMS_HOLD_NOT_FOUND', `冻结单不存在或已释放: ${holdId}`);
  }
}

// ── 盘点（M17）───────────────────────────────────────

/** 盘点单不存在 */
export class StocktakeNotFoundError extends CoreError {
  constructor(stocktakeNo: string) {
    super('WMS_STOCKTAKE_NOT_FOUND', `盘点单不存在: ${stocktakeNo}`);
  }
}

/** 盘点单号已存在（业务键唯一） */
export class StocktakeExistsError extends CoreError {
  constructor(stocktakeNo: string) {
    super('WMS_STOCKTAKE_EXISTS', `盘点单号已存在: ${stocktakeNo}`);
  }
}

/** 盘点单不在盘点中状态（count/close/cancel 只对 created 态开放） */
export class StocktakeNotOpenError extends CoreError {
  constructor(stocktakeNo: string, state: string) {
    const label = state === 'closed' ? '已关单' : state === 'canceled' ? '已取消' : state;
    super('WMS_STOCKTAKE_NOT_OPEN', `盘点单 ${stocktakeNo} 已${label}——只有盘点中的单据才能操作`);
  }
}

/** 关单时仍有未盘行（全部行录入实盘数后才能关单收敛差异） */
export class StocktakeLinesUncountedError extends CoreError {
  constructor(stocktakeNo: string, uncounted: number) {
    super(
      'WMS_STOCKTAKE_LINES_UNCOUNTED',
      `盘点单 ${stocktakeNo} 还有 ${uncounted} 行未录实盘数——全部录完后才能关单（不需要的行请录 0）`,
    );
  }
}

/** 实盘录入的库位不在盘点范围内 */
export class StocktakeScopeViolationError extends CoreError {
  constructor(stocktakeNo: string, locationCode: string) {
    super(
      'WMS_STOCKTAKE_SCOPE_VIOLATION',
      `库位 ${locationCode} 不在盘点单 ${stocktakeNo} 的盘点范围内`,
    );
  }
}

// ── 往来单位（M21）───────────────────────────────────

/** 往来单位编码已存在（业务键唯一） */
export class PartnerAlreadyExistsError extends CoreError {
  constructor(partnerCode: string) {
    super('WMS_PARTNER_EXISTS', `往来单位编码已存在: ${partnerCode}`);
  }
}

/** 往来单位不存在 */
export class PartnerNotFoundError extends CoreError {
  constructor(partnerCode: string) {
    super('WMS_PARTNER_NOT_FOUND', `往来单位不存在: ${partnerCode}`);
  }
}

/** 往来单位种类与单据方向不匹配（入库=供应商 / 出库=客户） */
export class PartnerKindMismatchError extends CoreError {
  constructor(partnerCode: string, kind: string, direction: string) {
    super(
      'WMS_PARTNER_KIND_MISMATCH',
      `往来单位 ${partnerCode} 是${kind === 'supplier' ? '供应商' : '客户'}，不适用于${
        direction === 'in' ? '入库' : '出库'
      }单（入库单选供应商，出库单选客户）`,
    );
  }
}

// ── 商品 / 多规格（SPU 层）─────────────────────────

/** 商品编码已存在（业务键唯一） */
export class ProductAlreadyExistsError extends CoreError {
  constructor(productCode: string) {
    super('WMS_PRODUCT_EXISTS', `商品编码已存在: ${productCode}`);
  }
}

/** 商品不存在 */
export class ProductNotFoundError extends CoreError {
  constructor(productCode: string) {
    super('WMS_PRODUCT_NOT_FOUND', `商品不存在: ${productCode}`);
  }
}

/** 商品已停用：不再允许新挂或改挂规格（已挂 SKU 与库存照常） */
export class ProductArchivedError extends CoreError {
  constructor(productCode: string) {
    super(
      'WMS_PRODUCT_ARCHIVED',
      `商品 ${productCode} 已停用，不能再挂或改规格。先 wms.product.unarchive 恢复，或另建商品。`,
    );
  }
}

/** 规格组合与商品维度定义对不上（缺维度、多键、取值不在清单内） */
export class VariantAttrsMismatchError extends CoreError {
  constructor(productCode: string, detail: string) {
    super('WMS_VARIANT_ATTRS_MISMATCH', `商品 ${productCode} 的规格组合不对：${detail}`);
  }
}

/** 同一商品下规格组合已被其他 SKU 占用 */
export class VariantComboExistsError extends CoreError {
  constructor(productCode: string, combo: string, skuCode: string) {
    super(
      'WMS_VARIANT_COMBO_EXISTS',
      `商品 ${productCode} 的规格 ${combo} 已被 SKU ${skuCode} 使用——同一商品下一个组合只能有一个 SKU`,
    );
  }
}

/** 规格维度定义改动会甩开已挂 SKU 的组合（删了在用的维度/取值，或无维度↔有维度翻转） */
export class SpecDimInUseError extends CoreError {
  constructor(productCode: string, detail: string) {
    super('WMS_SPEC_DIM_IN_USE', `商品 ${productCode} 的规格维度不能这样改：${detail}`);
  }
}

// ── 包装单位换算 ─────────────────────────────────────

/** 包装单位定义不合法（重名 / 比例非正 / 与基本单位重名 / 超上限） */
export class SkuPackagesInvalidError extends CoreError {
  constructor(detail: string) {
    super('WMS_SKU_PACKAGES_INVALID', `包装单位定义不对：${detail}`);
  }
}

/** 单据行选了该 SKU 没定义过的包装单位 */
export class OrderLineUnitUnknownError extends CoreError {
  constructor(skuCode: string, unit: string) {
    super(
      'WMS_ORDER_LINE_UNIT_UNKNOWN',
      `SKU ${skuCode} 没有定义包装单位「${unit}」。先在所属商品的默认包装（或该 SKU 单独设置）里定义，或改回基本单位`,
    );
  }
}

// ── 上架（M21，module.putaway）───────────────────────

/** 上架只对入库单开放（出库单调用了 wms.order.putaway） */
export class PutawayOnlyInboundError extends CoreError {
  constructor(orderNo: string) {
    super('WMS_PUTAWAY_ONLY_INBOUND', `上架只适用于入库单：${orderNo} 是出库单`);
  }
}

/** 一行分到多个库位时，数量没写清或超过本行 */
export class PutawayQuantityError extends CoreError {
  constructor(detail: string) {
    super('WMS_PUTAWAY_QUANTITY', detail);
  }
}

/** 上架目标行未找到（sku+源库位+批次 匹配不到入库单行） */
export class PutawayLineNotFoundError extends CoreError {
  constructor(orderNo: string, lineKey: string) {
    super('WMS_PUTAWAY_LINE_NOT_FOUND', `入库单 ${orderNo} 中找不到匹配的上架行: ${lineKey}`);
  }
}

// ── 短收短发（module.partial）────────────────────────

/** 模块关闭时拒绝改少数量。不传 lines 时仍按订单数量整单入账。 */
export class PartialDisabledError extends CoreError {
  constructor() {
    super(
      'WMS_PARTIAL_DISABLED',
      '短收短发已关闭（module.partial）。这次转移请按订单数量整单入账，或在设置里重新启用该模块。',
    );
  }
}

/** 实收/实发对不上单据行，或同一行指定了两次 */
export class PartialLineNotFoundError extends CoreError {
  constructor(lineKey: string) {
    super('WMS_PARTIAL_LINE', `单据里没有这条明细，或实收/实发重复指定了它: ${lineKey}`);
  }
}

/** 实收/实发大于订单数量 */
export class PartialQtyExceededError extends CoreError {
  constructor(lineKey: string, ordered: number, actual: number) {
    super('WMS_PARTIAL_QTY', `明细 ${lineKey} 的实收/实发 ${actual} 大于订单数量 ${ordered}`);
  }
}

/** 已经入过账的行，冲销只能按已入账数量，不能再改 */
export class PartialUnwindError extends CoreError {
  constructor(lineKey: string, posted: number, asked: number) {
    super('WMS_PARTIAL_UNWIND', `明细 ${lineKey} 已入账 ${posted}，冲销不能改成 ${asked}`);
  }
}

/** 这次转移不动库存，不接受实收/实发 */
export class PartialNotOnPostError extends CoreError {
  constructor() {
    super('WMS_PARTIAL_NOT_ON_POST', '这次转移不动库存，不能改实收/实发数量');
  }
}

// ── 退货（module.return）────────────────────────────

/** 模块关闭时拒绝带原单号建单。不带原单号的出入库不受影响。 */
export class ReturnDisabledError extends CoreError {
  constructor() {
    super('WMS_RETURN_DISABLED', '退货已关闭（module.return）。请去掉原单号，或在设置里重新启用该模块。');
  }
}

/** 退货方向必须和原单相反 */
export class ReturnDirectionError extends CoreError {
  constructor(orderNo: string, sourceDirection: string) {
    const hint = sourceDirection === 'out' ? '入库单（客退）' : '出库单（退供）';
    super('WMS_RETURN_DIRECTION', `原单 ${orderNo} 只能开${hint}`);
  }
}

/** 原单还没入账，没有可退的数量 */
export class ReturnNotPostedError extends CoreError {
  constructor(orderNo: string, state: string) {
    super('WMS_RETURN_NOT_POSTED', `原单 ${orderNo} 当前是 ${state}，还没有入账，不能退货`);
  }
}

/** 退货单不能再当原单 */
export class ReturnOfReturnError extends CoreError {
  constructor(orderNo: string) {
    super('WMS_RETURN_OF_RETURN', `${orderNo} 本身是退货单，不能再对它退货`);
  }
}

/** 原单没有这个 SKU + 批次 */
export class ReturnLineNotFoundError extends CoreError {
  constructor(skuCode: string, batchNo: string) {
    super('WMS_RETURN_LINE', `原单没有 SKU ${skuCode} 批次 ${batchNo}`);
  }
}

/** 超过原单剩余可退数量 */
export class ReturnQtyExceededError extends CoreError {
  constructor(skuCode: string, batchNo: string, remaining: number, asked: number) {
    super(
      'WMS_RETURN_QTY',
      `SKU ${skuCode} 批次 ${batchNo} 还可退 ${remaining}，这次要退 ${asked}`,
    );
  }
}

/** 退货行的批次必须是原单上的批次，不能再按策略拆 */
export class ReturnAllocationError extends CoreError {
  constructor() {
    super('WMS_RETURN_ALLOCATION', '退货单不分配批次，请按原单批次填写，不要传 allocation');
  }
}

// ── 到货预报（module.asn）──────────────────────────

/** 模块关闭时拒绝开预报。不带预报参数的直接入库不受影响。 */
export class AsnDisabledError extends CoreError {
  constructor() {
    super('WMS_ASN_DISABLED', '到货预报已关闭（module.asn）。请去掉预报参数，或在设置里重新启用该模块。');
  }
}

/** 预报只适用于入库 */
export class AsnDirectionError extends CoreError {
  constructor() {
    super('WMS_ASN_DIRECTION', '到货预报只能开入库单');
  }
}

/** 预报和退货不能是同一张单 */
export class AsnWithReturnError extends CoreError {
  constructor() {
    super('WMS_ASN_WITH_RETURN', '到货预报不能同时是退货单');
  }
}

/** 预计到货日必须是 YYYY-MM-DD，且只能写在预报单上 */
export class AsnExpectedAtError extends CoreError {
  constructor(value: string) {
    super('WMS_ASN_EXPECTED_AT', `预计到货日无效：${value}。请用 YYYY-MM-DD，并且要打开到货预报。`);
  }
}

// ── 补货（module.replenish）─────────────────────────

/** 模块关闭时拒绝生成补货单。低库存预警不受影响。 */
export class ReplenishDisabledError extends CoreError {
  constructor() {
    super(
      'WMS_REPLENISH_DISABLED',
      '补货已关闭（module.replenish）。低库存预警仍在；请在设置里重新启用该模块后再生成补货单。',
    );
  }
}

/** 没有可补的数量。不产生事件。 */
export class ReplenishEmptyError extends CoreError {
  constructor() {
    super('WMS_REPLENISH_EMPTY', '没有需要补的货');
  }
}

/** 指定的 SKU 当前没有正的补货缺口（已停用、不缺、或在途已经盖住） */
export class ReplenishNotShortError extends CoreError {
  constructor(skuCode: string) {
    super('WMS_REPLENISH_NOT_SHORT', `SKU ${skuCode} 没有需要补的数量`);
  }
}

/** 指定数量超过当前缺口。不产生事件。 */
export class ReplenishQtyError extends CoreError {
  constructor(skuCode: string, suggested: number) {
    super('WMS_REPLENISH_QTY', `SKU ${skuCode} 的补货数量不能超过缺口 ${suggested}`);
  }
}

/** 上架源桶余量不足（该行收货入库的库位/批次余量已被挪用） */
export class PutawaySourceShortError extends CoreError {
  constructor(skuCode: string, locationCode: string, batchNo: string, needed: number, available: number) {
    super(
      'WMS_PUTAWAY_SOURCE_SHORT',
      `SKU ${skuCode} 在库位 ${locationCode} 批次 ${batchNo} 余量不足：需 ${needed}，仅有 ${available}——该行收货库存已被挪用`,
    );
  }
}

/**
 * 上架量超过本单在该源桶上的「待上架份额」。
 *
 * 份额 = 本单名下该桶的流水净额（收货 + / 已上架 −）。共享库位（DEFAULT）里
 * 堆着多张单的货，桶余量够不代表够自己这一份——别的单多扣了会把差额转嫁给
 * 下一张单（PutawaySourceShortError 只报余量、指不出是谁挪的）。本错误按单据
 * 记账，把责任落在越界的那张单上。
 */
export class PutawayOrderShareError extends CoreError {
  constructor(
    orderNo: string,
    skuCode: string,
    locationCode: string,
    batchNo: string,
    needed: number,
    ownShare: number,
  ) {
    super(
      'WMS_PUTAWAY_ORDER_SHARE',
      `入库单 ${orderNo} 的 SKU ${skuCode} 在库位 ${locationCode} 批次 ${batchNo} 只能上架自己收的货：` +
        `本次要 ${needed}，本单在该桶还剩 ${ownShare}（收货 − 已上架）。` +
        `差额说明这张单被重复上架，或收货库存被别的单据挪用了`,
    );
  }
}

/**
 * 同一次上架里出现完全重复的目标（SKU + 源库位 + 批次 + 目标库位 四项全同）。
 * 重复项会被当成「拆到多处」各自落一对 ± 流水，等于把同一份货搬两遍。
 */
export class PutawayDuplicateTargetError extends CoreError {
  constructor(orderNo: string, lineKey: string, toLocationCode: string, times: number) {
    super(
      'WMS_PUTAWAY_DUPLICATE_TARGET',
      `入库单 ${orderNo} 的 ${lineKey} 重复写了 ${times} 次目标库位 ${toLocationCode}——` +
        `同一处只写一行；要分数量请合并成一行并写 quantity`,
    );
  }
}

// ── 拣货单（M21）─────────────────────────────────────

/** 拣货单不存在 */
export class PickingNotFoundError extends CoreError {
  constructor(pickingNo: string) {
    super('WMS_PICKING_NOT_FOUND', `拣货单不存在: ${pickingNo}`);
  }
}

/** 拣货单号已存在（业务键唯一） */
export class PickingExistsError extends CoreError {
  constructor(pickingNo: string) {
    super('WMS_PICKING_EXISTS', `拣货单号已存在: ${pickingNo}`);
  }
}

/** 拣货单不在拣货中状态（pick/close/cancel 只对 created 态开放） */
export class PickingNotOpenError extends CoreError {
  constructor(pickingNo: string, state: string) {
    const label = state === 'closed' ? '已关单' : state === 'canceled' ? '已取消' : state;
    super('WMS_PICKING_NOT_OPEN', `拣货单 ${pickingNo} 已${label}——只有拣货中的单据才能操作`);
  }
}

/** 同一张拣货单上的出库单会进入不同状态 */
export class PickingCloseSplitError extends CoreError {
  constructor(pickingNo: string) {
    super(
      'PICKING_CLOSE_SPLIT',
      `拣货单 ${pickingNo} 里的出库单会进入不同状态。同一张拣货单不能一半已拣货、一半已发货。先把条件改成同一目标，再关单。`,
    );
  }
}

/** 关单时仍有未拣满的行 */
export class PickingIncompleteError extends CoreError {
  constructor(pickingNo: string, unpicked: number) {
    super(
      'WMS_PICKING_INCOMPLETE',
      `拣货单 ${pickingNo} 还有 ${unpicked} 行未拣满。没开短发时，每一行都要拣到应拣数量才能关单。开了短发也要先录入实拣，没动过的行不能直接关。`,
    );
  }
}

/** 锁定的批次或库位不允许改拣 */
export class PickingSubstitutionError extends CoreError {
  constructor(skuCode: string, detail: string) {
    super('WMS_PICKING_SUBSTITUTION', `SKU ${skuCode} 不能改拣：${detail}`);
  }
}

/** 出库单还有未关的拣货单，不能直接发货 */
export class PickingStillOpenError extends CoreError {
  constructor(orderNo: string, pickingNo: string) {
    super(
      'WMS_PICKING_STILL_OPEN',
      `出库单 ${orderNo} 还有未关的拣货单 ${pickingNo}。要直接发货，先取消这张拣货单。`,
    );
  }
}

/** 上架开着时，已收货不能直接完成 */
export class PutawayRequiredError extends CoreError {
  constructor(orderNo: string) {
    super(
      'WMS_PUTAWAY_REQUIRED',
      `入库单 ${orderNo} 已开启上架。收货后要先上架，不能直接完成。`,
    );
  }
}

/** 拣货开着时，不能靠单据流转直接发货或完成 */
export class PickingRequiredError extends CoreError {
  constructor(orderNo: string) {
    super(
      'WMS_PICKING_REQUIRED',
      `出库单 ${orderNo} 已开启拣货。先在拣货单里拣完并关单（进入已拣货），再在出库单上发货。不能直接发货或完成。`,
    );
  }
}

/** 质检开着时，已收货不能直接上架或完成 */
export class QcRequiredError extends CoreError {
  constructor(orderNo: string) {
    super('WMS_QC_REQUIRED', `入库单 ${orderNo} 已开启质检。收货后要先质检，不能直接上架或完成。`);
  }
}

/** 质检结果缺失、写错，或写到了不是质检的转移上 */
export class QcResultError extends CoreError {
  constructor(message: string) {
    super('WMS_QC_RESULT', message);
  }
}

/** 波次开着时，已创建不能直接拣货、发货或完成 */
export class WaveRequiredError extends CoreError {
  constructor(orderNo: string) {
    super('WMS_WAVE_REQUIRED', `出库单 ${orderNo} 已开启波次。要先组波，不能直接拣货、发货或完成。`);
  }
}

/** 波次开着时，不能用单据流转直接改成已组波。要在波次页把单放进一个波次。 */
export class WaveBatchRequiredError extends CoreError {
  constructor(orderNo: string) {
    super(
      'WMS_WAVE_BATCH_REQUIRED',
      `出库单 ${orderNo} 要在波次页组波。勾上要一起拣的单，系统会给出波次号，并按库位把数量加总。`,
    );
  }
}

/** 订单释放已关闭。新单不进待释放。 */
export class ReleaseDisabledError extends CoreError {
  constructor() {
    super('WMS_RELEASE_DISABLED', '订单释放已关闭。新的出库单直接按原流程走。还在待释放的单，执行释放会直接放行。');
  }
}

/** 释放开着时，已创建或待释放不能跳过闸门。 */
export class ReleaseRequiredError extends CoreError {
  constructor(orderNo: string) {
    super('WMS_RELEASE_REQUIRED', `出库单 ${orderNo} 要先释放。可用量够了才能组波、拣货或发货。`);
  }
}

/** 不能用单据流转直接改成已释放。要走释放。 */
export class ReleaseRunRequiredError extends CoreError {
  constructor(orderNo: string) {
    super('WMS_RELEASE_RUN_REQUIRED', `出库单 ${orderNo} 要在释放页放行。系统按可用量检查，不够就继续等。`);
  }
}

/** 指定的这一张可承诺量不够，整单保持待释放。 */
export class ReleaseShortError extends CoreError {
  constructor(orderNo: string, detail: string) {
    super('WMS_RELEASE_SHORT', `出库单 ${orderNo} 可承诺量不够：${detail}`);
  }
}

/** 只有待释放的出库单可以放行。 */
export class ReleaseStateError extends CoreError {
  constructor(orderNo: string) {
    super('WMS_RELEASE_STATE', `出库单 ${orderNo} 不是待释放，不能放行。`);
  }
}

/** 入库单不走释放。 */
export class ReleaseOrderError extends CoreError {
  constructor(orderNo: string) {
    super('WMS_RELEASE_ORDER', `单据 ${orderNo} 不是出库单，不能释放。`);
  }
}

/** 部分释放还不能把一行拆开。 */
export class ReleasePartialError extends CoreError {
  constructor() {
    super('WMS_RELEASE_PARTIAL', '部分释放还不能拆行。请先关掉这项设置，整单够数才放。');
  }
}

/** GS1 模块关闭。已登记的码还在，扫码按普通文本处理。 */
export class Gs1DisabledError extends CoreError {
  constructor() {
    super('WMS_GS1_DISABLED', 'GS1 条码已关闭。扫到的码按普通文本处理。已登记的码留在商品上。');
  }
}

/** GTIN 已经登记在某个商品上。 */
export class Gs1ExistsError extends CoreError {
  constructor(gtin: string, skuCode: string) {
    super('WMS_GS1_EXISTS', `GTIN ${gtin} 已登记在 ${skuCode}`);
  }
}

/** GTIN 格式或校验位不对，或码是空的。 */
export class Gs1CodeError extends CoreError {
  constructor(message: string) {
    super('WMS_GS1_CODE', message);
  }
}

/** 这个 GTIN 和别的商品的条码或包装条码是同一个码。 */
export class Gs1BarcodeConflictError extends CoreError {
  constructor(gtin: string, skuCode: string) {
    super('WMS_GS1_BARCODE', `GTIN ${gtin} 和 ${skuCode} 的条码相同`);
  }
}

/** 多级包装模块关闭。已登记的尺寸还在，单据仍按原来的包装单位录入。 */
export class PackagingDisabledError extends CoreError {
  constructor() {
    super('WMS_PACKAGING_DISABLED', '多级包装已关闭。单据仍按原来的包装单位录入。已登记的尺寸留在商品上。');
  }
}

/** 包装层级写不进去，或和商品上的换算对不上。 */
export class PackagingLevelError extends CoreError {
  constructor(message: string) {
    super('WMS_PACKAGING_LEVEL', message);
  }
}

/** 纸箱型号写不进去。 */
export class PackagingCartonError extends CoreError {
  constructor(message: string) {
    super('WMS_PACKAGING_CARTON', message);
  }
}

/** 单还在未拣的波次里，不能单独转入拣货。 */
export class WaveBatchPickError extends CoreError {
  constructor(orderNo: string, waveNo: string) {
    super(
      'WMS_WAVE_BATCH_PICK',
      `出库单 ${orderNo} 在波次 ${waveNo} 里。要整波一起拣，请到波次页点「按这波拣货」。`,
    );
  }
}

export class WaveDisabledError extends CoreError {
  constructor() {
    super('WMS_WAVE_DISABLED', '波次已关闭。新的出库单不用组波。');
  }
}

export class WaveNotFoundError extends CoreError {
  constructor(waveNo: string) {
    super('WMS_WAVE_NOT_FOUND', `没有这张波次：${waveNo}`);
  }
}

export class WaveExistsError extends CoreError {
  constructor(waveNo: string) {
    super('WMS_WAVE_EXISTS', `波次号 ${waveNo} 已经有了`);
  }
}

export class WaveNoOrdersError extends CoreError {
  constructor() {
    super('WMS_WAVE_NO_ORDERS', '组波至少要一张出库单');
  }
}

export class WaveOrderStateError extends CoreError {
  constructor(orderNo: string, state: string) {
    super('WMS_WAVE_ORDER_STATE', `出库单 ${orderNo} 现在是「${state}」，只有已创建的出库单可以组进波次`);
  }
}

export class WaveOrderTakenError extends CoreError {
  constructor(orderNo: string, waveNo: string) {
    super('WMS_WAVE_ORDER_TAKEN', `出库单 ${orderNo} 已经在波次 ${waveNo} 里`);
  }
}

export class WaveNotOpenError extends CoreError {
  constructor(waveNo: string, state: string) {
    super('WMS_WAVE_NOT_OPEN', `波次 ${waveNo} 现在是「${state}」，不能再改`);
  }
}

export class WaveMembersMovedError extends CoreError {
  constructor(waveNo: string, orderNos: string) {
    super(
      'WMS_WAVE_MEMBERS_MOVED',
      `波次 ${waveNo} 里的 ${orderNos} 已经离开已组波。取消这波后，把还要拣的单重新组。`,
    );
  }
}

export class WavePickUnavailableError extends CoreError {
  constructor(waveNo: string) {
    super(
      'WMS_WAVE_PICK_UNAVAILABLE',
      `波次 ${waveNo} 的拣货清单在波次页。拣货关着，各张单继续去复核、打包、装车或发货。`,
    );
  }
}

/** 波次里各单进入拣货的库存效果不一致。整波不写事件。 */
export class WaveEffectSplitError extends CoreError {
  constructor(waveNo: string) {
    super(
      'WMS_WAVE_EFFECT_SPLIT',
      `波次 ${waveNo} 里的出库单在进入拣货时库存效果不一致。整波不动。先把条件改成同一种效果，再按波次拣货。`,
    );
  }
}

export class BatchDisabledError extends CoreError {
  constructor() {
    super('WMS_BATCH_DISABLED', '分播已关闭。新的出库单不用按格口分。');
  }
}

export class BatchNotFoundError extends CoreError {
  constructor(batchNo: string) {
    super('WMS_BATCH_NOT_FOUND', `没有这个分播批次：${batchNo}`);
  }
}

export class BatchExistsError extends CoreError {
  constructor(batchNo: string) {
    super('WMS_BATCH_EXISTS', `分播批次号 ${batchNo} 已经有了`);
  }
}

export class BatchNoOrdersError extends CoreError {
  constructor() {
    super('WMS_BATCH_NO_ORDERS', '分播至少要一张出库单');
  }
}

export class BatchOrderStateError extends CoreError {
  constructor(orderNo: string, state: string) {
    super('WMS_BATCH_ORDER_STATE', `出库单 ${orderNo} 现在是「${state}」，只有已创建或已释放的出库单可以分播`);
  }
}

export class BatchOrderTakenError extends CoreError {
  constructor(orderNo: string, batchNo: string) {
    super('WMS_BATCH_ORDER_TAKEN', `出库单 ${orderNo} 已经在分播批次 ${batchNo} 里`);
  }
}

export class BatchWaveConflictError extends CoreError {
  constructor(orderNo: string, waveNo: string) {
    super('WMS_BATCH_IN_WAVE', `出库单 ${orderNo} 已经在波次 ${waveNo} 里，不能再分播。要分播就先取消那一波。`);
  }
}

export class BatchNotOpenError extends CoreError {
  constructor(batchNo: string, state: string) {
    super('WMS_BATCH_NOT_OPEN', `分播批次 ${batchNo} 现在是「${state}」，不能再改`);
  }
}

export class BatchMembersMovedError extends CoreError {
  constructor(batchNo: string, orderNos: string) {
    super(
      'WMS_BATCH_MEMBERS_MOVED',
      `分播批次 ${batchNo} 里的 ${orderNos} 已经离开已分播。取消这批后，把还要拣的单重新分。`,
    );
  }
}

export class BatchPickUnavailableError extends CoreError {
  constructor(batchNo: string) {
    super(
      'WMS_BATCH_PICK_UNAVAILABLE',
      `分播批次 ${batchNo} 的格口清单在分播页。拣货关着，各张单继续去复核、打包、装车或发货。`,
    );
  }
}

export class BatchEffectSplitError extends CoreError {
  constructor(batchNo: string) {
    super(
      'WMS_BATCH_EFFECT_SPLIT',
      `分播批次 ${batchNo} 里的出库单在进入拣货时库存效果不一致。整批不动。先把条件改成同一种效果，再开始分播。`,
    );
  }
}

export class BatchTooManyError extends CoreError {
  constructor(count: number, limit: number) {
    super('WMS_BATCH_TOO_MANY', `这一批有 ${count} 张出库单，格口上限是 ${limit}。少勾几张，或到规则里调高分播上限。`);
  }
}

/** 分播开着时，不能用单据流转直接改成已分播。 */
export class BatchRequiredError extends CoreError {
  constructor(orderNo: string) {
    super('WMS_BATCH_REQUIRED', `出库单 ${orderNo} 要分播的话，请到分播页勾上，不要直接改状态。`);
  }
}

/** 单还在未拣的分播批次里，不能单独转入拣货。 */
export class BatchPickError extends CoreError {
  constructor(orderNo: string, batchNo: string) {
    super('WMS_BATCH_PICK', `出库单 ${orderNo} 在分播批次 ${batchNo} 里。要整批一起拣，请到分播页点「开始分播」。`);
  }
}

/** 复核开着时，不能跳过复核去打包、装车、发货或完成 */
export class ReviewRequiredError extends CoreError {
  constructor(orderNo: string) {
    super('WMS_REVIEW_REQUIRED', `出库单 ${orderNo} 已开启复核。要先复核，不能直接打包、装车、发货或完成。`);
  }
}

/** 打包开着时，不能跳过打包去装车、发货或完成 */
export class PackRequiredError extends CoreError {
  constructor(orderNo: string) {
    super('WMS_PACK_REQUIRED', `出库单 ${orderNo} 已开启打包。要先打包，不能直接装车、发货或完成。`);
  }
}

/** 装车开着时，不能跳过装车去发货或完成 */
export class LoadRequiredError extends CoreError {
  constructor(orderNo: string) {
    super('WMS_LOAD_REQUIRED', `出库单 ${orderNo} 已开启装车。要先装车，不能直接发货或完成。`);
  }
}

/** 上架目标库位超过容量，且仓库把库容设成拒绝 */
export class PutawayCapacityError extends CoreError {
  constructor(locationCode: string, capacity: number, onHand: number, adding: number) {
    super(
      'WMS_PUTAWAY_CAPACITY',
      `库位 ${locationCode} 容量 ${capacity}，现在 ${onHand}，再放 ${adding} 放不下`,
    );
  }
}

/** 实拣量超过应拣量 */
export class PickingOverPickError extends CoreError {
  constructor(pickingNo: string, lineKey: string, toPick: number, already: number, given: number) {
    super(
      'WMS_PICKING_OVER_PICK',
      `拣货单 ${pickingNo} 行 ${lineKey} 实拣超量：应拣 ${toPick}，已拣 ${already}，本次 ${given}`,
    );
  }
}

/** 建单时出库单不在「拣货中」状态 */
export class PickingOrderStateError extends CoreError {
  constructor(orderNo: string, state: string) {
    super(
      'WMS_PICKING_ORDER_STATE',
      `出库单 ${orderNo} 当前状态为 ${state}——只有「拣货中」状态的出库单才能聚合进拣货单`,
    );
  }
}

/** 拣货单行未找到（pickingNo + orderNo + skuCode + 建议批次 定位不到行） */
export class PickingLineNotFoundError extends CoreError {
  constructor(pickingNo: string, lineKey: string) {
    super('WMS_PICKING_LINE_NOT_FOUND', `拣货单 ${pickingNo} 中没有匹配的行：${lineKey}`);
  }
}

/** 建单时未提供任何出库单 */
export class PickingNoOrdersError extends CoreError {
  constructor() {
    super('WMS_PICKING_NO_ORDERS', 'orderNos 不能为空——至少聚合一张「拣货中」状态的出库单');
  }
}

// ── 调拨（transfer）─────────────────────────────────

/** 调拨单不存在 */
export class TransferNotFoundError extends CoreError {
  constructor(transferNo: string) {
    super('WMS_TRANSFER_NOT_FOUND', `调拨单不存在: ${transferNo}`);
  }
}

/** 调拨单号已存在（业务键唯一） */
export class TransferExistsError extends CoreError {
  constructor(transferNo: string) {
    super('WMS_TRANSFER_EXISTS', `调拨单号已存在: ${transferNo}`);
  }
}

/** 调拨单状态不满足本次操作（ship 只对 created；receive 只对 inTransit；cancel 只对 created） */
export class TransferStateError extends CoreError {
  constructor(transferNo: string, state: string, action: string) {
    const label =
      state === 'inTransit' ? '在途' : state === 'completed' ? '已完成' : state === 'canceled' ? '已取消' : state;
    super(
      'WMS_TRANSFER_STATE',
      `调拨单 ${transferNo} 当前是「${label}」，不能${action}——发货只对新建单，收货只对在途单，取消只对新建单`,
    );
  }
}

/** 调拨单至少要一行明细 */
export class TransferNoLinesError extends CoreError {
  constructor() {
    super('WMS_TRANSFER_NO_LINES', '调拨单至少要一行明细（SKU + 源库位 + 目标库位 + 数量）');
  }
}

// ── 报损（scrap）───────────────────────────────────

/** 报损单不存在 */
export class ScrapNotFoundError extends CoreError {
  constructor(scrapNo: string) {
    super('WMS_SCRAP_NOT_FOUND', `报损单不存在: ${scrapNo}`);
  }
}

/** 报损单号已存在（业务键唯一） */
export class ScrapExistsError extends CoreError {
  constructor(scrapNo: string) {
    super('WMS_SCRAP_EXISTS', `报损单号已存在: ${scrapNo}`);
  }
}

/** 报损单状态不满足本次操作（confirm/cancel 只对 created） */
export class ScrapStateError extends CoreError {
  constructor(scrapNo: string, state: string, action: string) {
    const label = state === 'confirmed' ? '已确认' : state === 'canceled' ? '已取消' : state;
    super('WMS_SCRAP_STATE', `报损单 ${scrapNo} 当前是「${label}」，不能${action}——只有待确认的单才能操作`);
  }
}

/** 报损单至少要一行明细 */
export class ScrapNoLinesError extends CoreError {
  constructor() {
    super('WMS_SCRAP_NO_LINES', '报损单至少要一行明细（SKU + 库位 + 数量）');
  }
}

/** 库位正在盘点，结束前不能改这个范围里的库存 */
export class StocktakeLocationLockedError extends CoreError {
  constructor(where: string, stocktakeNo: string) {
    super('WMS_STOCKTAKE_LOCKED', `${where}正在盘点（${stocktakeNo}），结束前不能改这些库存`);
  }
}

/** 报表定义不合格，或跑的时候缺了参数。不产生事件。 */
export class ReportInvalidError extends CoreError {
  constructor(message: string) {
    super('WMS_REPORT_INVALID', message);
  }
}

/** 要改或删的报表不存在 */
export class ReportNotFoundError extends CoreError {
  constructor(reportId: string) {
    super('WMS_REPORT_NOT_FOUND', `没有这张报表：${reportId}`);
  }
}

/** 报表模块关闭时不能保存或删除。已经保存的报表还在。 */
export class ReportDisabledError extends CoreError {
  constructor() {
    super('WMS_REPORT_DISABLED', '报表已关闭（module.report）。已经保存的报表还在；请在模块里重新启用后再改。');
  }
}

/** 编码对照写不进去：编码不合法，或这一对已经被占用。 */
export class IntegrationCodeError extends CoreError {
  constructor(message: string) {
    super('INTEGRATION_CODE', message);
  }
}

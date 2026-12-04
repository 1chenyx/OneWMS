import type { ReportParameter, ReportSection } from '../reports/types.js';
import type { OrderDirection } from '../state/order-state-machine.js';
import type { ZoneKind } from '../zone-kinds.js';

/**
 * 领域事件目录（DESIGN.md §8.2 事件目录的 wms 子集）。
 *
 * 纪律：
 *  - 类型全部**过去时**——事件是已发生的事实，不是命令（§8.2）；
 *  - 命名空间 `wms.实体.动作`，与工具 id `wms.动词.名词` 区分；
 *  - payload 结构在此集中声明——投影与工具共用同一份类型，避免漂移。
 *
 * 依赖说明：本文件单向依赖 state/order-state-machine 的纯类型
 * （领域词汇表同源）；db/migrations.ts 反向引用本文件的 DEFAULT_LOCATION_ID
 * （DDL 插值单一来源）——两条都是基础层内登记依赖。
 */
export const WMS_EVENT_TYPES = {
  skuCreated: 'wms.sku.created',
  skuUpdated: 'wms.sku.updated',
  skuGtinBound: 'wms.sku.gtin_bound',
  skuPackLevelsSet: 'wms.sku.pack_levels_set',
  packagingCartonsSet: 'wms.packaging.cartons_set',
  productCreated: 'wms.product.created',
  productUpdated: 'wms.product.updated',
  locationCreated: 'wms.location.created',
  locationUpdated: 'wms.location.updated',
  warehouseCreated: 'wms.warehouse.created',
  warehouseUpdated: 'wms.warehouse.updated',
  carrierCreated: 'wms.carrier.created',
  carrierUpdated: 'wms.carrier.updated',
  shipmentRegistered: 'wms.shipment.registered',
  shipmentTracked: 'wms.shipment.tracked',
  zoneCreated: 'wms.zone.created',
  zoneUpdated: 'wms.zone.updated',
  serialReceived: 'wms.serial.received',
  serialMoved: 'wms.serial.moved',
  serialIssued: 'wms.serial.issued',
  lpnCreated: 'wms.lpn.created',
  lpnMoved: 'wms.lpn.moved',
  lpnPacked: 'wms.lpn.packed',
  partnerCreated: 'wms.partner.created',
  partnerUpdated: 'wms.partner.updated',
  ownerCreated: 'wms.owner.created',
  ownerUpdated: 'wms.owner.updated',
  ownerArchived: 'wms.owner.archived',
  orderCreated: 'wms.order.created',
  orderRevised: 'wms.order.revised',
  orderStateChanged: 'wms.order.state_changed',
  orderConflictDismissed: 'wms.order.conflict_dismissed',
  orderConflictAccepted: 'wms.order.conflict_accepted',
  inventoryAdjusted: 'wms.inventory.adjusted',
  inventoryHeld: 'wms.inventory.held',
  inventoryReleased: 'wms.inventory.released',
  inventoryReserved: 'wms.inventory.reserved',
  inventoryReservationReleased: 'wms.inventory.reservation_released',
  stocktakeCreated: 'wms.stocktake.created',
  stocktakeCounted: 'wms.stocktake.counted',
  stocktakeStateChanged: 'wms.stocktake.state_changed',
  pickingCreated: 'wms.picking.created',
  pickingPicked: 'wms.picking.picked',
  pickingStateChanged: 'wms.picking.state_changed',
  waveCreated: 'wms.wave.created',
  waveStateChanged: 'wms.wave.state_changed',
  batchCreated: 'wms.batchpick.created',
  batchStateChanged: 'wms.batchpick.state_changed',
  transferCreated: 'wms.transfer.created',
  transferStateChanged: 'wms.transfer.state_changed',
  scrapCreated: 'wms.scrap.created',
  scrapStateChanged: 'wms.scrap.state_changed',
  reportSaved: 'wms.report.saved',
  reportDeleted: 'wms.report.deleted',
  integrationCodeBound: 'wms.integration.code_bound',
  integrationCodeUnbound: 'wms.integration.code_unbound',
} as const;

export type WmsEventType = (typeof WMS_EVENT_TYPES)[keyof typeof WMS_EVENT_TYPES];

/** 判断事件类型是否属于本领域（投影分发的第一道过滤） */
export function isWmsEventType(type: string): type is WmsEventType {
  return Object.values(WMS_EVENT_TYPES).includes(type as WmsEventType);
}

/**
 * 默认库位保留词（M10）——虚拟桶，不占 wms_location 表：
 *  - 所有「未指定库位」的库存/流水归宿（老库历史数据自动收敛于此）；
 *  - id 与 code 同值，工具层拒绝创建同名实体；
 *  - 放在 catalog（领域词汇表同源），migrations DDL 插值引用——单一来源。
 */
export const DEFAULT_LOCATION_ID = 'DEFAULT';

/**
 * 默认批次保留词（M11）——虚拟桶，不占任何实体表：
 *  - 所有「未指定批次」的库存/流水归宿（老库历史数据自动收敛于此）；
 *  - 与 DEFAULT_LOCATION_ID 同词面同语义「未指定」，工具层拒绝对它声明效期；
 *  - 放在 catalog（领域词汇表同源），migrations DDL 插值引用——单一来源。
 */
export const DEFAULT_BATCH_NO = 'DEFAULT';

/** 未归属货主。多货主关着时全部库存落在这一桶；老事件不带 ownerId 也归这里。 */
export const UNASSIGNED_OWNER_ID = '';

// ── payload 结构 ──────────────────────────────────────────────

/** 一个包装单位定义：1 个「unit」= ratio 个基本单位（如 1 箱 = 24 瓶） */
export interface SkuPackageDef {
  readonly unit: string;
  readonly ratio: number;
}

/** 一个 GTIN 登记到商品上。gtin 是 14 位规范形。 */
export interface SkuGtinBoundPayload {
  readonly gtinId: string;
  readonly skuId: string;
  readonly skuCode: string;
  readonly gtin: string;
  readonly qtyPerCode: number;
}

export interface SkuPackLevelPayload {
  readonly levelId: string;
  readonly name: string;
  readonly qtyPerLevel: number;
  readonly barcode?: string | null;
  readonly lengthMm?: number | null;
  readonly widthMm?: number | null;
  readonly heightMm?: number | null;
  readonly weightG?: number | null;
}

/** 整体替换一个商品的包装层级。空数组等于清空。 */
export interface SkuPackLevelsSetPayload {
  readonly skuId: string;
  readonly skuCode: string;
  readonly levels: readonly SkuPackLevelPayload[];
}

export interface PackagingCartonPayload {
  readonly cartonId: string;
  readonly cartonCode: string;
  readonly name: string;
  readonly lengthMm: number;
  readonly widthMm: number;
  readonly heightMm: number;
}

/** 整体替换本库的纸箱型号。空数组等于清空。 */
export interface PackagingCartonsSetPayload {
  readonly cartons: readonly PackagingCartonPayload[];
}

export interface SkuCreatedPayload {
  readonly skuId: string;
  readonly skuCode: string;
  readonly name: string;
  /** 条码（M18，可选）：扫码枪识读用（EAN/Code128 等）；同库唯一（NULL 互不冲突） */
  readonly barcode?: string;
  /** 安全库存（M20，可选）：低库存预警阈值；0 = 不预警（缺省）。预警按可用量（余量−冻结）判定 */
  readonly reorderPoint?: number;
  /** 单位（A3，可选）：数量单位（如 kg / 箱 / 件）；空 = 数量不显示单位（兼容存量） */
  readonly unit?: string;
  /**
   * 包装单位（换算，可选）：[{unit:'箱', ratio:24}]——1 箱 = 24 个基本单位（unit 字段）。
   * 单据行可选包装单位录入，落事件前换算成基本单位。缺省 = 无包装单位。
   */
  readonly packages?: readonly SkuPackageDef[];
  /**
   * 包装级条码（可选）：{"箱":"690..."}——扫这个码 = 识别出该 SKU 且按「箱」录入。
   * 键必须是该 SKU 的包装单位（自有或继承商品的）；同库所有码位（基本条码 +
   * 全部包装条码）互不重码。缺省 = 无包装条码。
   */
  readonly packageBarcodes?: Record<string, string>;
  /** 按序列号管理（module.serial）。缺省 = 否 */
  readonly serialTracked?: boolean;
  /** 标准成本价（module.price），按基本单位。缺省 = 不标价 */
  readonly costPrice?: number;
  /** 标准售价（module.price），按基本单位。缺省 = 不标价 */
  readonly salePrice?: number;
  /** 固定上架库位。定向上架的「固定库位」规则用它。缺省 = 没设 */
  readonly putawayLocationId?: string;
  /**
   * 所属商品（多规格，可选）：挂上后本 SKU 是该商品的一个规格组合；缺省 = 独立商品
   * （不挂 SPU，兼容存量）。productId 必须是同库已存在的 wms_product.id（工具层守卫）。
   */
  readonly productId?: string;
  /**
   * 规格组合（多规格，可选）：维度名 → 取值（如 {"颜色":"红","尺码":"S"}）。
   * 键与取值须对齐所属商品的 spec_dims、且同商品下组合唯一（工具层守卫）。
   * 缺省 = 未声明组合。与 productId 成对出现。
   */
  readonly variantAttrs?: Record<string, string>;
  /** 字段注册表驱动的扩展字段（§5.2：核心列固定 + ext_data JSON 列） */
  readonly extData?: Record<string, unknown>;
}

export interface SkuUpdatedPayload {
  readonly skuId: string;
  readonly skuCode: string;
  readonly name?: string;
  /** 条码（M18，可选）：显式传才改（未传保持不变——与 name/extData 同一 LWW 语义） */
  readonly barcode?: string;
  /** 安全库存（M20，可选）：显式传才改；传 0 = 关闭该 SKU 的预警 */
  readonly reorderPoint?: number;
  /** 单位（A3，可选）：显式传才改；空串 = 清空单位 */
  readonly unit?: string;
  /**
   * 包装单位（换算）：显式传才改（整体替换）；[] = 清空。包名与 ratio 的校验在工具层。
   * 删改包定义不影响已开单——行上另有 enteredQty/enteredUnit 录入快照。
   */
  readonly packages?: readonly SkuPackageDef[];
  /**
   * 包装级条码（箱码）：显式传才改（整体替换）；{} = 清空。键须对齐 SKU 的包装单位，
   * 全库所有码位互不重码（工具层守卫）。删掉条码不影响历史单据。
   */
  readonly packageBarcodes?: Record<string, string>;
  /** 按序列号管理。缺省 = 不改。只有 module.serial 启用时工具才会写。 */
  readonly serialTracked?: boolean;
  /** 标准成本价。缺省 = 不改。null = 清空。只有 module.price 启用时工具才会写。 */
  readonly costPrice?: number | null;
  /** 标准售价。缺省 = 不改。null = 清空。只有 module.price 启用时工具才会写。 */
  readonly salePrice?: number | null;
  /** 固定上架库位。缺省 = 不改。null = 清空。 */
  readonly putawayLocationId?: string | null;
  /**
   * 档案状态（A2 软停用）：active = 启用（缺省）；archived = 已停用。
   * 只由 wms.sku.archive / wms.sku.unarchive 两个专用工具写入（不开放给通用 update）——
   * 停用 = 从列表/选择器隐藏 + 退出低库存/效期预警；剩余库存照常可扣（数据一条不动）。
   */
  readonly status?: 'active' | 'archived';
  /**
   * 改挂商品（多规格）：显式传才改（LWW）；换挂是少见操作，工具层校验
   * 新商品存在 + variantAttrs 对齐其 spec_dims。不开放「脱挂回独立商品」。
   */
  readonly productId?: string;
  /** 规格组合（多规格）：显式传才改（LWW，JSON 整体覆盖）；与 productId 联动校验 */
  readonly variantAttrs?: Record<string, string>;
  readonly extData?: Record<string, unknown>;
}

// ── 商品（product，多规格 SPU 层）payload ──────────────────────

/** 一个规格维度的定义：名称 + 取值清单（顺序即展示序，如 颜色: [红, 黑, 白]） */
export interface ProductSpecDim {
  readonly name: string;
  readonly values: readonly string[];
}

/**
 * 商品诞生（多规格 SPU 层）：wms_sku 的上一级归组，product_code 全库唯一。
 * 商品本身不参与库存维度——每个规格组合仍是一行 SKU（sku.created 携带
 * productId + variantAttrs 挂回本商品）。specDims 缺省/空 = 不声明规格维度。
 */
export interface ProductCreatedPayload {
  readonly productId: string;
  readonly productCode: string;
  readonly name: string;
  /** 规格维度定义：[{name:'颜色',values:['红','黑']},{name:'尺码',values:['S','M']}]；空 = 无维度 */
  readonly specDims?: readonly ProductSpecDim[];
  /**
   * 默认基本单位（可选，如 瓶 / 件）：挂在本商品下、自己没设单位的 SKU 继承它。
   * 空 = 未设。定义了 packages 时它是换算的分母。
   */
  readonly unit?: string;
  /**
   * 默认包装单位（可选）：[{unit:'箱', ratio:24}]——1 箱 = 24 个基本单位（unit）。
   * 挂在本商品下、自己没定义包装的 SKU 继承它。缺省 = 无包装单位。
   */
  readonly packages?: readonly SkuPackageDef[];
  readonly extData?: Record<string, unknown>;
}

/**
 * 商品更新（LWW：只携带变更字段；productCode 是业务键不可改——历史 SKU 引用它的 id）。
 * specDims 显式传才改：新增取值可以，删掉已被 SKU variantAttrs 用到的取值由工具层拒绝。
 * unit 显式传才改（空串 = 清空）；packages 显式传才改（整体替换，[] = 清空）。
 * 改了以后，继承它们的 SKU 立即按新值走——已开单据行另有录入快照，不受影响。
 */
export interface ProductUpdatedPayload {
  readonly productId: string;
  readonly productCode: string;
  readonly name?: string;
  /** 规格维度定义。缺省 = 不改。整体覆盖（JSON 数组一次替换） */
  readonly specDims?: readonly ProductSpecDim[];
  /** 默认基本单位：不传 = 不改；空串 = 清空（有默认包装时不能清） */
  readonly unit?: string;
  /** 默认包装单位：不传 = 不改；[] = 清空；否则整体替换 */
  readonly packages?: readonly SkuPackageDef[];
  /**
   * 档案状态（A2 软停用先例）：active = 启用（缺省）；archived = 已停用。
   * 只由 wms.product.archive / wms.product.unarchive 两个专用工具写入（不开放给
   * 通用 update）——停用 = 从商品列表隐藏、不再允许新挂规格；已挂 SKU 与库存
   * 照常（数据一条不动）。
   */
  readonly status?: 'active' | 'archived';
  readonly extData?: Record<string, unknown>;
}

export interface LocationCreatedPayload {
  readonly locationId: string;
  readonly locationCode: string;
  readonly name: string;
  /** 所属仓库（module.warehouse）。缺省 = 未分仓 */
  readonly warehouseId?: string;
  /** 所属库区（module.zone）。缺省 = 未分区 */
  readonly zoneId?: string;
  /** 库容。缺省 = 不限。上架是否拦截由 settings.putawayCapacity 决定 */
  readonly capacity?: number;
}

/** 库位更名（LWW：只携带变更字段；locationCode 是业务键不可改——历史单据引用它） */
export interface LocationUpdatedPayload {
  readonly locationId: string;
  readonly locationCode: string;
  readonly name?: string;
  /**
   * 所属仓库。缺省 = 不改。null = 划出仓库。
   * 只有 module.warehouse 启用时工具才会写这个字段。
   */
  readonly warehouseId?: string | null;
  /**
   * 所属库区。缺省 = 不改。null = 划出库区。
   * 只有 module.zone 启用时工具才会写这个字段。
   */
  readonly zoneId?: string | null;
  /** 库容。缺省 = 不改。null = 改回不限 */
  readonly capacity?: number | null;
}

export interface ZoneCreatedPayload {
  readonly zoneId: string;
  readonly zoneCode: string;
  readonly name: string;
  readonly kind: ZoneKind;
  /** 所属仓库。缺省 = 未分仓 */
  readonly warehouseId?: string;
}

/** 库区更名、改分类或改所属仓库。zoneCode 是业务键，不可改。 */
export interface ZoneUpdatedPayload {
  readonly zoneId: string;
  readonly zoneCode: string;
  readonly name?: string;
  readonly kind?: ZoneKind;
  /** 缺省 = 不改。null = 划出仓库。 */
  readonly warehouseId?: string | null;
}

export interface WarehouseCreatedPayload {
  readonly warehouseId: string;
  readonly warehouseCode: string;
  readonly name: string;
}

/** 仓库更名。warehouseCode 是业务键，不可改。 */
export interface WarehouseUpdatedPayload {
  readonly warehouseId: string;
  readonly warehouseCode: string;
  readonly name?: string;
}

/** 承运商档案。serviceType 是 express / line / pickup，创建后不能改。 */
export interface CarrierCreatedPayload {
  readonly carrierId: string;
  readonly carrierCode: string;
  readonly name: string;
  readonly serviceType: 'express' | 'line' | 'pickup';
  readonly settlement?: string;
  readonly contact?: string;
  readonly phone?: string;
  readonly note?: string;
}

/** 承运商改资料。编码和种类不改。缺省字段表示不改。 */
export interface CarrierUpdatedPayload {
  readonly carrierId: string;
  readonly carrierCode: string;
  readonly name?: string;
  readonly settlement?: string;
  readonly contact?: string;
  readonly phone?: string;
  readonly note?: string;
}

/**
 * 出库单登记或补登运单。同一张单只有一条。
 * 缺省字段表示不改；第一次登记时缺省就是空。
 */
export interface ShipmentRegisteredPayload {
  readonly shipmentId: string;
  readonly orderId: string;
  readonly orderNo: string;
  readonly carrierId?: string;
  readonly waybillNo?: string;
  readonly packageCount?: number;
  readonly grossWeight?: number;
}

/** 运单轨迹。node 是 picked_up / in_transit / signed。 */
export interface ShipmentTrackedPayload {
  readonly trackId: string;
  readonly shipmentId: string;
  readonly orderId: string;
  readonly orderNo: string;
  readonly node: 'picked_up' | 'in_transit' | 'signed';
  readonly note?: string;
}

/** 序列号入库（新号，或已出库的号重新入库）。一件一个号。 */
export interface SerialReceivedPayload {
  readonly serialId: string;
  readonly serialNo: string;
  readonly skuId: string;
  readonly locationId: string;
  readonly batchNo: string;
}

/**
 * 序列号换位置。lpnId 缺省 = 托盘归属不改；null = 离开托盘；字符串 = 装进该托盘。
 */
export interface SerialMovedPayload {
  readonly serialId: string;
  readonly serialNo: string;
  readonly locationId: string;
  readonly batchNo: string;
  readonly lpnId?: string | null;
}

/** 序列号出库。号还在，状态变为已出库，可以再入库。 */
export interface SerialIssuedPayload {
  readonly serialId: string;
  readonly serialNo: string;
}

/** 托盘诞生。locationId 可以是虚拟库位 DEFAULT。 */
export interface LpnCreatedPayload {
  readonly lpnId: string;
  readonly lpnCode: string;
  readonly locationId: string;
}

/** 整托换库位。库存流水另记，这里只改托盘自己的位置。 */
export interface LpnMovedPayload {
  readonly lpnId: string;
  readonly lpnCode: string;
  readonly locationId: string;
}

/**
 * 托盘上某个 SKU+批次的件数。quantity 是装完之后的总数。
 * 0 = 这行卸空，投影删行。
 */
export interface LpnPackedPayload {
  readonly lpnId: string;
  readonly lineId: string;
  readonly skuId: string;
  readonly batchNo: string;
  readonly quantity: number;
}

// ── 往来单位（partner）payload ────────────────────────────────

/**
 * 往来单位诞生（M21）：供应商/客户统一实体（kind 区分），全库 partner_code 唯一。
 * created 携带全量字段；updated 只携带变更字段（LWW，未传保持不变）。
 */
export interface PartnerCreatedPayload {
  readonly partnerId: string;
  readonly partnerCode: string;
  /** supplier = 供应商（入库单往来单位）/ customer = 客户（出库单往来单位） */
  readonly kind: 'supplier' | 'customer';
  readonly name: string;
  readonly contact?: string;
  readonly phone?: string;
  readonly address?: string;
  readonly note?: string;
  readonly extData?: Record<string, unknown>;
}

export interface OwnerCreatedPayload {
  readonly ownerId: string;
  readonly ownerCode: string;
  readonly name: string;
  readonly note?: string;
}

export interface OwnerUpdatedPayload {
  readonly ownerId: string;
  readonly ownerCode: string;
  readonly name?: string;
  /** null = 清空备注 */
  readonly note?: string | null;
}

export interface OwnerArchivedPayload {
  readonly ownerId: string;
  readonly ownerCode: string;
  readonly status: 'active' | 'archived';
}

export interface PartnerUpdatedPayload {
  readonly partnerId: string;
  readonly partnerCode: string;
  readonly name?: string;
  readonly contact?: string;
  readonly phone?: string;
  readonly address?: string;
  readonly note?: string;
  readonly extData?: Record<string, unknown>;
}

export interface OrderLinePayload {
  readonly skuId: string;
  /** 数量（恒为基本单位）：unit 选了包装单位时由工具层换算后落这里 */
  readonly quantity: number;
  /**
   * 录入快照（包装换算）：开单时的原录入（如 2 / 箱）。纯展示用，库存与
   * fulfilledQty 都按基本单位。缺省 = 按基本单位录入（不写快照，兼容存量）。
   */
  readonly enteredQty?: number;
  readonly enteredUnit?: string;
  /** 收货上架/发货扣减的目标库位（镜像行内 skuId-only 先例不带 code；缺省 DEFAULT，投影层兜底） */
  readonly locationId?: string;
  /** 批次维度（M11）：入库行声明批次（新批次可带效期）、出库行指定扣减批次；缺省 DEFAULT 虚拟批次 */
  readonly batchNo?: string;
  /** 批次效期（YYYY-MM-DD，仅入库行有意义）：随收货流水登记，同批次后继流水须一致（工具层校验） */
  readonly batchExpiryDate?: string;
  /** 序列号（module.serial）。一个号一件。缺省 = 这行不带序列号 */
  readonly serials?: readonly string[];
  /**
   * 单价（module.price），按基本单位。缺省 = 这行不标价。
   * 金额不入库，查询时用数量乘这个价。
   */
  readonly unitPrice?: number;
}

export interface OrderCreatedPayload {
  readonly orderId: string;
  readonly orderNo: string;
  readonly direction: OrderDirection;
  /** 往来单位 id（M21，可选）：入库单=供应商 / 出库单=客户；缺省 null */
  readonly partnerId?: string;
  /** 原单 id（module.return）。缺省 = 普通出入库 */
  readonly returnOfOrderId?: string;
  /**
   * 到货预报（module.asn）。在场 = 单据从已预报起步，收货前不加库存。
   * 缺省 = 直接入库，状态仍是 created。
   */
  readonly asn?: { readonly expectedAt?: string };
  /**
   * 补货单（module.replenish）。true = 按安全库存缺口开出的普通入库单。
   * 缺省 = 不是补货单。只有 wms.replenish.create 会写上。
   */
  readonly replenishment?: boolean;
  /**
   * 出库行写了批次时的约束。缺省 = 按仓库设置，再缺省是建议。
   * 没填批次的行不看这个字段。
   */
  readonly batchConstraint?: 'prefer' | 'lock';
  /** 出库行写了库位时的约束。缺省 = 按仓库设置，再缺省是建议。 */
  readonly locationConstraint?: 'prefer' | 'lock';
  /** 释放优先级 1-9，数字越小越先放。缺省 = 没写（查询时按 5）。 */
  readonly priority?: number;
  /** 货主 id（module.owner）。缺省 = 未归属。 */
  readonly ownerId?: string;
  readonly lines: readonly OrderLinePayload[];
  readonly note?: string;
}

/**
 * 修订单据内容（尚未改状态）。
 * 在场的字段才覆盖；lines 在场则整单明细替换。
 * 单号、方向、状态、原单、补货标记不在这条事件里。
 */
export interface OrderRevisedPayload {
  readonly orderId: string;
  readonly orderNo: string;
  /** null = 去掉往来单位 */
  readonly partnerId?: string | null;
  /** null = 清空备注 */
  readonly note?: string | null;
  /** null = 清空预计到货日。只有预报单会带这个字段 */
  readonly expectedAt?: string | null;
  /** 在场 = 用这一份明细替换原来的行。缺省 = 明细不动 */
  readonly lines?: readonly OrderLinePayload[];
}

/** 一次转移之后某行的净入账（module.partial）。正=净入库，负=净出库，0=冲平或实数为零 */
export interface OrderFulfillmentPayload {
  readonly skuId: string;
  readonly locationId?: string;
  readonly batchNo?: string;
  readonly quantity: number;
}

export interface OrderStateChangedPayload {
  readonly orderId: string;
  readonly orderNo: string;
  readonly direction: OrderDirection;
  /** 状态词汇由流程配置定义（模块可贡献新状态）——事件是事实记录，不持词汇表权威（M8） */
  readonly from: string;
  readonly to: string;
  /**
   * 本转移改写的行净入账。缺省 = 这些行仍按订单数量理解（旧事件、整单入账）。
   * 只在短收短发或冲销已记账的行时出现。
   */
  readonly fulfillments?: readonly OrderFulfillmentPayload[];
  /** 质检结果。只有走到已质检或质检不合格时才写，后面的转移不覆盖。 */
  readonly qcResult?: 'pass' | 'concession' | 'fail';
  /** 质检说明。可空。 */
  readonly qcNote?: string;
}

/** 关闭一条状态冲突（驳回或接受）。eventId 是冲突的那条 state_changed */
export interface OrderConflictResolvedPayload {
  readonly eventId: string;
  readonly orderId: string;
  readonly orderNo: string;
}

export interface InventoryAdjustedPayload {
  readonly skuId: string;
  readonly skuCode: string;
  /** 正数入库 / 负数出库——只有流水事件，没有「改库存」事件（§8.2） */
  readonly delta: number;
  readonly reason: string;
  /** 库位维度（M10）：镜像 skuId+skuCode 双携带先例；缺省 DEFAULT，投影层兜底 */
  readonly locationId?: string;
  readonly locationCode?: string;
  /** 批次维度（M11）：缺省 DEFAULT 虚拟批次，投影层兜底；批次随首条流水诞生（无实体表） */
  readonly batchNo?: string;
  /** 批次效期（YYYY-MM-DD）：同批次首个非空效期登记后，后继流水必须一致（工具层校验） */
  readonly batchExpiryDate?: string;
  readonly orderId?: string;
  readonly orderNo?: string;
  /** 货主 id（module.owner）。缺省 = 未归属，投影层兜底。 */
  readonly ownerId?: string;
}

// ── 冻结（M19）payload ─────────────────────────────────────────

/**
 * 冻结诞生（M19）：把某 SKU 的一部分数量冻结（质检隔离 / 客订预留等）。
 * 冻结量不可被单据出库消耗：可用量 = 全库位合计余量 − 冻结合计（SKU 级）。
 * 不落库存流水——冻结不改物理量，wms_inventory_ledger 只记物理增减；
 * 冻结的真相在 held/released 事件对，投影是 wms_inventory_hold 表。
 */
export interface InventoryHeldPayload {
  readonly holdId: string;
  readonly skuId: string;
  /** 镜像 skuId+skuCode 双携带先例（投影与调用方免联查） */
  readonly skuCode: string;
  readonly quantity: number;
  readonly reason: string;
  /** 货主 id。缺省 = 未归属。冻结只挡住这个货主的可用量。 */
  readonly ownerId?: string;
}

/**
 * 冻结释放（M19）：整笔解除（按 holdId 定位）。released 事件不携带数量——
 * 数量在 held 事件里，投影按 holdId 删行；释放原因可选（如 质检合格放行）。
 */
export interface InventoryReleasedPayload {
  readonly holdId: string;
  readonly skuId: string;
  readonly skuCode: string;
  readonly reason?: string;
}

/**
 * 拣货占用诞生（module.reservation）：出库单进入只预检的转移时，按行把数量
 * 标成不可再被其他出库单拿走。不改物理量、不落库存流水。
 * 投影是 wms_inventory_reservation 的活动行，幂等键 = reservationId。
 */
export interface InventoryReservedPayload {
  readonly reservationId: string;
  readonly orderId: string;
  readonly orderNo: string;
  readonly skuId: string;
  readonly skuCode: string;
  readonly locationId: string;
  readonly locationCode: string;
  readonly batchNo: string;
  readonly quantity: number;
  /** 货主 id。缺省 = 未归属。占用只挡住这个货主的这一桶。 */
  readonly ownerId?: string;
}

/** 拣货占用释放：发货或取消时按 reservationId 删掉活动行。数量留在事件里供审计。 */
export interface InventoryReservationReleasedPayload {
  readonly reservationId: string;
  readonly orderId: string;
  readonly orderNo: string;
  readonly skuId: string;
  readonly skuCode: string;
  readonly locationId: string;
  readonly locationCode: string;
  readonly batchNo: string;
  readonly quantity: number;
}

// ── 盘点（M17）payload ─────────────────────────────────────────

/**
 * 盘点单诞生（M17）。范围是库位 id 列表：null = 全场盘点。
 * 事件只携带范围声明，不携带账面快照——账面行由投影在应用本事件时
 * 查库存汇总现值生成（事件是事实，快照是派生缓存，禁冗余）。
 */
export interface StocktakeCreatedPayload {
  readonly stocktakeId: string;
  readonly stocktakeNo: string;
  /** 盘点范围：库位 id 列表；null = 全场（所有库位含 DEFAULT 虚拟桶） */
  readonly locationIds: string[] | null;
  readonly note?: string;
}

/**
 * 一个桶的实盘数（M17）。同桶重盘 = 再落一条 counted 事件，投影 upsert 覆盖
 * （后到者胜，全序重放天然收敛）。countedQty 允许 0（盘亏到零）。
 */
export interface StocktakeCountedPayload {
  readonly stocktakeId: string;
  readonly stocktakeNo: string;
  readonly skuId: string;
  readonly skuCode: string;
  readonly locationId: string;
  readonly locationCode: string;
  readonly batchNo: string;
  readonly countedQty: number;
  /** 货主 id。缺省 = 未归属。同库位同批次的不同货主各记一行。 */
  readonly ownerId?: string;
}

/**
 * 盘点单生命周期（M17）：created → closed / canceled。
 * 固定语义词汇（不进 Profile workflows）——盘点的生命周期不因配置而变；
 * 差异调整不落新事件类型：close 发的就是普通 inventory.adjusted
 * （reason: stocktake:{单号}），与单据联动共用同一条流水通道。
 */
export interface StocktakeStateChangedPayload {
  readonly stocktakeId: string;
  readonly stocktakeNo: string;
  readonly from: string;
  readonly to: string;
}

// ── 拣货单（picking，M21）payload ─────────────────────────────

/** 拣货单行 payload：一行 = 关联出库单行（四段键定位）+ 建议桶 + 待拣量 */
export interface PickingLinePayload {
  /** 拣货单行 id（pickingId:orderLineId 派生，重放幂等键） */
  readonly lineId: string;
  readonly orderId: string;
  readonly orderNo: string;
  /** 关联出库单行 id（= orderId:skuId:locationId:batchNo 四段派生） */
  readonly orderLineId: string;
  readonly skuId: string;
  readonly skuCode: string;
  readonly qtyToPick: number;
  /** 建议桶（行声明的库位/批次；分配策略展开后的具体桶） */
  readonly suggestedLocationId: string;
  readonly suggestedLocationCode: string;
  readonly suggestedBatchNo: string;
  /** 建单时能整托凑上的托。只是建议，确认时还可以改。 */
  readonly suggestedLpns?: readonly { lpnId: string; lpnCode: string; quantity: number }[];
}

/**
 * 拣货单诞生（M21）：聚合多张「拣货中」出库单的行成一张拣货单。
 * 行的建议桶随事件携带（建单时点的事实）；实拣是后续 picked 事件的增量。
 */
export interface PickingCreatedPayload {
  readonly pickingId: string;
  readonly pickingNo: string;
  readonly lines: readonly PickingLinePayload[];
  readonly note?: string;
}

/**
 * 一行实拣记录（M21）。pickedQty 是本行累计实拣量（后到者胜，重盘覆盖）；
 * 实拣桶缺省用建议桶，picker 可改拣其他库位/批次（记录事实）。
 * 不落库存流水——扣减发生在关单（close）时的 inventory.adjusted。
 */
export interface PickingAllocationPayload {
  readonly locationId: string;
  readonly locationCode?: string;
  readonly batchNo: string;
  readonly quantity: number;
}

export interface PickingPickedPayload {
  readonly pickingId: string;
  readonly pickingNo: string;
  readonly lineId: string;
  readonly pickedQty: number;
  readonly pickedLocationId?: string;
  readonly pickedLocationCode?: string;
  readonly pickedBatchNo?: string;
  /**
   * 这一行的全部实绩。在场时覆盖该行原来的桶。
   * 缺省 = 旧事件的单桶，由 pickedLocation / pickedBatch / pickedQty 表达。
   * 空数组配合 pickedQty 0 = 这行明确拣了 0。
   */
  readonly allocations?: readonly PickingAllocationPayload[];
  /**
   * 这一行按整托拣走的托。在场时覆盖原来的托。
   * 缺省或空数组 = 这行不按托拣。
   */
  readonly lpns?: readonly { lpnId: string; lpnCode: string; batchNo: string; quantity: number }[];
}

/**
 * 拣货单生命周期（M21）：created → closed / canceled（固定词汇，不进 Profile
 * workflows——M17 盘点先例）。close 联动的扣减是普通 inventory.adjusted
 * （reason: picking:{单号}）+ 各出库单的 order.state_changed，不落新事件类型。
 */
export interface PickingStateChangedPayload {
  readonly pickingId: string;
  readonly pickingNo: string;
  readonly from: string;
  readonly to: string;
}

// ── 波次（wave）payload ───────────────────────────────────────

export interface WaveOrderPayload {
  readonly orderId: string;
  readonly orderNo: string;
}

/**
 * 波次诞生：多张已创建的出库单收进同一波。
 * 每张单另写 order.state_changed 到 waved。组波不动库存。
 */
export interface WaveCreatedPayload {
  readonly waveId: string;
  readonly waveNo: string;
  readonly orders: readonly WaveOrderPayload[];
  readonly note?: string;
}

/** open → picking（带上生成的拣货单号）或 canceled。 */
export interface WaveStateChangedPayload {
  readonly waveId: string;
  readonly waveNo: string;
  readonly from: string;
  readonly to: string;
  readonly pickingNo?: string;
}

// ── 分播（batchpick，播种格口）payload ─────────────────────────

export interface BatchOrderPayload {
  readonly orderId: string;
  readonly orderNo: string;
  /** 格口从 1 起，按勾选顺序。一张单一个格口。 */
  readonly binNo: number;
}

/**
 * 分播批次诞生：多张已创建或已释放的出库单收进同一批，并分好格口。
 * 每张单另写 order.state_changed 到 batched。组批不动库存。
 */
export interface BatchCreatedPayload {
  readonly batchId: string;
  readonly batchNo: string;
  readonly orders: readonly BatchOrderPayload[];
  readonly note?: string;
}

/** open → picking（带上生成的拣货单号）或 canceled。 */
export interface BatchStateChangedPayload {
  readonly batchId: string;
  readonly batchNo: string;
  readonly from: string;
  readonly to: string;
  readonly pickingNo?: string;
}

// ── 调拨（transfer）payload ─────────────────────────

/** 调拨单行：一行 = SKU + 源库位 + 目标库位 + 批次 + 数量（源目标可属不同仓库） */
export interface TransferLinePayload {
  readonly skuId: string;
  readonly skuCode: string;
  readonly fromLocationId: string;
  readonly fromLocationCode: string;
  readonly toLocationId: string;
  readonly toLocationCode: string;
  readonly batchNo: string;
  readonly quantity: number;
  /** 序列号。建单时记下，发货才出库，收货才进目标库位。 */
  readonly serials?: readonly string[];
}

/**
 * 调拨单诞生：跨仓/跨库位转移的两阶段单据。
 * 生命周期固定：created → inTransit（ship，源库位扣减）→ completed
 * （receive，目标库位加增）；created 阶段可 canceled（不动库存）。
 * 库存影响不落新事件类型：ship/receive 发的就是普通 inventory.adjusted
 * （reason: transfer:{单号}），与盘点/拣货共用同一条流水通道。
 */
export interface TransferCreatedPayload {
  readonly transferId: string;
  readonly transferNo: string;
  /** 源仓库 id（可选展示；缺省 null = 未分仓） */
  readonly fromWarehouseId: string | null;
  /** 目标仓库 id（可选展示；缺省 null = 未分仓） */
  readonly toWarehouseId: string | null;
  readonly lines: readonly TransferLinePayload[];
  readonly note?: string;
  /** 货主 id。缺省 = 未归属。发货和收货都记在这个货主名下。 */
  readonly ownerId?: string;
}

export interface TransferStateChangedPayload {
  readonly transferId: string;
  readonly transferNo: string;
  readonly from: string;
  readonly to: string;
}

// ── 报损（scrap）payload ────────────────────────────

/** 报损单行：一行 = SKU + 库位 + 批次 + 数量 */
export interface ScrapLinePayload {
  readonly skuId: string;
  readonly skuCode: string;
  readonly locationId: string;
  readonly locationCode: string;
  readonly batchNo: string;
  readonly quantity: number;
  /** 序列号。建单时记下，确认才出库。 */
  readonly serials?: readonly string[];
}

/**
 * 报损单诞生：报废/损坏出库的单据化记录。
 * 生命周期固定：created → confirmed（逐行扣减）/ canceled（不动库存）。
 * 扣减不落新事件类型：confirm 发的就是普通 inventory.adjusted
 * （reason: scrap:{单号}）。
 */
export interface ScrapCreatedPayload {
  readonly scrapId: string;
  readonly scrapNo: string;
  readonly lines: readonly ScrapLinePayload[];
  readonly note?: string;
  /** 货主 id。缺省 = 未归属。确认时只扣这个货主的数量。 */
  readonly ownerId?: string;
}

export interface ScrapStateChangedPayload {
  readonly scrapId: string;
  readonly scrapNo: string;
  readonly from: string;
  readonly to: string;
}

/** 报表整份保存。再存一次是整份替换，重放按顺序覆盖。 */
export interface ReportSavedPayload {
  readonly reportId: string;
  readonly title: string;
  readonly note?: string;
  readonly parameters: readonly ReportParameter[];
  readonly sections: readonly ReportSection[];
}

export interface ReportDeletedPayload {
  readonly reportId: string;
}

/** 一条外部编码对照。同一连接器、同一实体下，对方编码和内部编码都只能出现一次。 */
export interface IntegrationCodeBoundPayload {
  readonly codeId: string;
  readonly connectorId: string;
  readonly entity: 'sku' | 'partner' | 'warehouse';
  readonly externalCode: string;
  readonly internalCode: string;
}

export interface IntegrationCodeUnboundPayload {
  readonly codeId: string;
  readonly connectorId: string;
  readonly entity: 'sku' | 'partner' | 'warehouse';
  readonly externalCode: string;
  readonly internalCode: string;
}

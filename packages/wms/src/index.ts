/**
 * @one/wms —— 仓储领域包（里程碑 2：出入库 + 状态机 + 库存流水；M10：库位管理；M11：批次/效期）。
 *
 *  - WmsDomain / WmsWorkspace   领域装配与工作区门面（追账 / 重放）
 *  - SkuView / LocationView / OrderView / InventoryView / StocktakeView   五个事件投影
 *  - wms.* 领域工具集           AI 与人机界面的共同通道（业务校验在 handler）
 *
 * 本包只 import @one/core 的公共 API（index.ts）——平台化口子纪律。
 * 本文件是本包公共 API 的唯一出口；分层规则见 docs/ARCHITECTURE.md。
 */
export { WmsDomain, WmsWorkspace } from './wms.js';
export { installedModuleSettings } from './template-baseline.js';

export { SkuView, type SkuRecord } from './views/sku-view.js';
export { ProductView, type ProductRecord } from './views/product-view.js';
export { LocationView, type LocationRecord } from './views/location-view.js';
export { WarehouseView, type WarehouseRecord } from './views/warehouse-view.js';
export {
  CarrierView,
  type CarrierRecord,
  type ShipmentRecord,
  type ShipmentTrackRecord,
} from './views/carrier-view.js';
export { ZoneView, type ZoneRecord } from './views/zone-view.js';
export { SerialView, type SerialRecord } from './views/serial-view.js';
export { LpnView, type LpnRecord, type LpnLineRecord } from './views/lpn-view.js';
export {
  OrderView,
  type OrderRecord,
  type OrderLineRecord,
  type OrderConflictRecord,
} from './views/order-view.js';
export {
  InventoryView,
  type InventoryRecord,
  type LedgerRecord,
  type HoldRecord,
  type ReservationRecord,
} from './views/inventory-view.js';
export {
  StocktakeView,
  type StocktakeRecord,
  type StocktakeLineRecord,
} from './views/stocktake-view.js';
export {
  TransferView,
  type TransferRecord,
  type TransferLineRecord,
} from './views/transfer-view.js';
export {
  ScrapView,
  type ScrapRecord,
  type ScrapLineRecord,
} from './views/scrap-view.js';
export { PartnerView, type PartnerRecord, type PartnerKind } from './views/partner-view.js';
export {
  PickingView,
  type PickingRecord,
  type PickingLineRecord,
} from './views/picking-view.js';

export {
  ORDER_TRANSITIONS,
  WORKFLOW_BY_DIRECTION,
  canTransition,
  assertTransition,
  transitionsFrom,
} from './state/order-state-machine.js';
export type {
  OrderDirection,
  OrderState,
  StateTransition,
  TransitionEdge,
} from './state/order-state-machine.js';

export { stockEffectOf, requiresAvailabilityCheck } from './state/inventory-effect.js';
export type { StockEffect } from './state/inventory-effect.js';

export { WMS_EVENT_TYPES, isWmsEventType, DEFAULT_LOCATION_ID, DEFAULT_BATCH_NO } from './events/catalog.js';
export type {
  WmsEventType,
  SkuCreatedPayload,
  SkuUpdatedPayload,
  ProductSpecDim,
  ProductCreatedPayload,
  ProductUpdatedPayload,
  LocationCreatedPayload,
  LocationUpdatedPayload,
  WarehouseCreatedPayload,
  WarehouseUpdatedPayload,
  ZoneCreatedPayload,
  ZoneUpdatedPayload,
  SerialReceivedPayload,
  SerialMovedPayload,
  SerialIssuedPayload,
  LpnCreatedPayload,
  LpnMovedPayload,
  LpnPackedPayload,
  OrderCreatedPayload,
  OrderRevisedPayload,
  OrderStateChangedPayload,
  OrderConflictResolvedPayload,
  OrderLinePayload,
  InventoryAdjustedPayload,
  InventoryHeldPayload,
  InventoryReleasedPayload,
  StocktakeCreatedPayload,
  StocktakeCountedPayload,
  StocktakeStateChangedPayload,
  PartnerCreatedPayload,
  PartnerUpdatedPayload,
  PickingCreatedPayload,
  PickingPickedPayload,
  PickingStateChangedPayload,
  PickingLinePayload,
} from './events/catalog.js';

export { migrateWms } from './db/migrations.js';
/** 投影组版本号：改派生语义时 +1，用户下次启动自动整组重建（机制见 @one/core） */
export { WMS_PROJECTION_GROUP, WMS_PROJECTION_VERSION } from './views/wms-projections.js';

export { createWmsTools } from './tools/wms-tools.js';
export { readWmsSettings } from './config/wms-settings.js';
export type { WmsSettings } from './config/wms-settings.js';
export { allocateCode, describeNumbering } from './numbering/allocate.js';
export type { NumberingPlaceView, NumberingView } from './numbering/allocate.js';
export {
  NUMBERING_PLACES,
  compilePattern,
  isNumberPlace,
  orderNumberPlace,
  readNumbering,
  sampleNumber,
} from './numbering/pattern.js';
export type { NumberPlaceId, NumberingRules } from './numbering/pattern.js';

export { applyMapping, outboundMatches } from './integration/map.js';
export {
  INTEGRATION_MODULE_ID,
  catchUpOutbound,
  emptyCodeLookup,
  type CodeLookupSource,
  httpFetch,
  loadIntegrationSettings,
  pollInbound,
  pushDue,
  receiveWebhook,
} from './integration/deliver.js';
export type {
  CatchUpResult,
  DeliverySkip,
  IntegrationFetch,
  IntegrationRequest,
  IntegrationResponse,
  PollResult,
  PushResult,
  ReceiveBody,
  ReceiveResult,
  SettingsLoad,
} from './integration/deliver.js';
export { IntegrationQueue, nextAttemptAt } from './integration/queue.js';
export type { InboxDisposition, InboxRow, OutboxMark, OutboxRow, OutboxStatus } from './integration/queue.js';
export { IntegrationSecretStore } from './integration/secrets.js';
export { IntegrationStoreError } from './integration/store-error.js';
export { validateConnector, validateIntegrationSettings } from './integration/validate.js';
export { INTEGRATION_DEFAULTS } from './integration/types.js';
export type {
  CanonicalKind,
  CodeEntity,
  CodeLookup,
  Connector,
  IntegrationIssue,
  IntegrationSettings,
  MapResult,
  Route,
  ValidateConnectorResult,
  ValidateSettingsResult,
  ValueSource,
} from './integration/types.js';

export { listOrdersWithLines, listOrdersWithLinesPage, withOrderLines } from './queries/order-queries.js';
export { getReturnable } from './queries/return-queries.js';
export { getReplenishment } from './queries/replenish-queries.js';
export type { ReplenishmentSuggestion } from './queries/replenish-queries.js';
export { listWarehouses, listWarehouseStock, presentDefaultLocation, presentLocation } from './queries/warehouse-queries.js';
export { listOwners } from './queries/owner-queries.js';
export { OwnerView, type OwnerRecord } from './views/owner-view.js';
export { listCarriers, listShipments } from './queries/carrier-queries.js';
export { listZones } from './queries/zone-queries.js';
export type { ZoneListRow } from './queries/zone-queries.js';
export { getProduct, listProducts, withProductCode, withSkuCount } from './queries/product-queries.js';
export { mergeEntityExt, redactEntityRecords } from './state/ext-audience.js';
export type { ProductListRow, SkuListRow } from './queries/product-queries.js';
export { ZONE_KINDS, isZoneKind, readEnabledZoneKinds, zoneKindLabel } from './zone-kinds.js';
export type { ZoneKind } from './zone-kinds.js';
export { listSerials, querySerial } from './queries/serial-queries.js';
export type { SerialRowView } from './queries/serial-queries.js';
export { listLpns, lpnStock } from './queries/lpn-queries.js';
export type { LpnListRow, LpnStockView, LpnStockLine } from './queries/lpn-queries.js';
export type { WarehouseListRow, WarehouseStock, WarehouseStockRow } from './queries/warehouse-queries.js';
export type { ReturnableLine, ReturnableView } from './queries/return-queries.js';
export type { OrderWithLines } from './queries/order-queries.js';
export { toListPage } from './queries/page.js';
export type { ListPage } from './queries/page.js';
export { listPickingsWithLines, withPickingLines } from './queries/picking-queries.js';
export { getWave, listWaves } from './queries/wave-queries.js';
export type { WaveDetail, WaveOrderView, WaveSummary, WaveWalkLine } from './queries/wave-queries.js';
export { getBatch, listBatches } from './queries/batch-queries.js';
export type { BatchDetail, BatchOrderView, BatchSummary, BatchWalkLine } from './queries/batch-queries.js';
export type { PickingWithLines, PickingLineWithMeta } from './queries/picking-queries.js';
export {
  getAlertSummary,
  getDashboardActivity,
  getDashboardOverview,
  getDashboardStock,
  getDashboardUrgent,
  getDashboardWorkload,
  getFlowTrend,
  getLocationDistribution,
  getOrderStats,
} from './queries/dashboard-queries.js';
export type {
  AlertSummary,
  DashboardActivityRow,
  DashboardHoldBrief,
  DashboardLowStock,
  DashboardOverview,
  DashboardSkuRank,
  DashboardStockFocus,
  DashboardUrgentRow,
  DashboardWorkload,
  FlowTrendPoint,
  LocationDistribution,
  OrderStateCount,
} from './queries/dashboard-queries.js';
export {
  auditInventory,
  getExpiryBoard,
  listHoldRows,
  listInventorySummary,
  listInventorySummaryPage,
  listInventorySlices,
  listLedger,
} from './queries/inventory-queries.js';
export type {
  ExpiryBatchRow,
  ExpiryBoard,
  ExpiryLevel,
  HoldListRow,
  InventoryAuditIssue,
  InventoryAuditKind,
  InventoryAuditReport,
  InventorySliceDetail,
  InventorySlicePage,
  InventorySliceRow,
  InventorySliceView,
  InventorySummaryPage,
  InventorySummaryRow,
  LedgerRow,
} from './queries/inventory-queries.js';
export {
  getStocktakeDetail,
  listStocktakeLineStates,
  listStocktakes,
  withStocktakeProgress,
} from './queries/stocktake-queries.js';
export type {
  StocktakeDetail,
  StocktakeLineState,
  StocktakeWithProgress,
} from './queries/stocktake-queries.js';
export { getTransferDetail, listTransfers, transferLineStates, withTransferCount } from './queries/transfer-queries.js';
export type { TransferDetail, TransferDetailLine, TransferWithCount } from './queries/transfer-queries.js';
export { getScrapDetail, listScraps, withScrapCount } from './queries/scrap-queries.js';
export { reportCatalog } from './reports/catalog.js';
export { REPORT_HTTP_PAGE_MAX } from './reports/catalog.js';
export type { ReportCatalog, ReportDefinition, ReportSection } from './reports/types.js';
export type { ScrapDetail, ScrapDetailLine, ScrapWithCount } from './queries/scrap-queries.js';

export {
  SkuAlreadyExistsError,
  SkuNotFoundError,
  SkuBarcodeExistsError,
  OrderAlreadyExistsError,
  OrderNotFoundError,
  OrderReviseRejectedError,
  LocationAlreadyExistsError,
  LocationNotFoundError,
  BatchExpiryMismatchError,
  AllocationInsufficientError,
  ExpiredBatchError,
  InvalidTransitionError,
  WorkflowNotFoundError,
  InsufficientStockError,
  StockHeldError,
  StockReservedError,
  HoldExceedsStockError,
  HoldNotFoundError,
  OrderConflictNotFoundError,
  OrderConflictClosedError,
  StocktakeNotFoundError,
  StocktakeExistsError,
  StocktakeNotOpenError,
  StocktakeLinesUncountedError,
  StocktakeScopeViolationError,
  PartnerAlreadyExistsError,
  PartnerNotFoundError,
  PartnerKindMismatchError,
  ProductAlreadyExistsError,
  ProductNotFoundError,
  ProductArchivedError,
  VariantAttrsMismatchError,
  VariantComboExistsError,
  SpecDimInUseError,
  SkuPackagesInvalidError,
  OrderLineUnitUnknownError,
  PutawayLineNotFoundError,
  PutawayQuantityError,
  PutawaySourceShortError,
  PutawayOrderShareError,
  PutawayDuplicateTargetError,
  PartialDisabledError,
  PartialLineNotFoundError,
  PartialQtyExceededError,
  PartialUnwindError,
  PartialNotOnPostError,
  ReturnDisabledError,
  ReturnDirectionError,
  ReturnNotPostedError,
  ReturnOfReturnError,
  ReturnLineNotFoundError,
  ReturnQtyExceededError,
  ReturnAllocationError,
  AsnDisabledError,
  AsnDirectionError,
  AsnWithReturnError,
  AsnExpectedAtError,
  ReplenishDisabledError,
  ReportInvalidError,
  ReportNotFoundError,
  ReportDisabledError,
  ReplenishEmptyError,
  ReplenishNotShortError,
  ReplenishQtyError,
  WarehouseDisabledError,
  WarehouseAlreadyExistsError,
  WarehouseNotFoundError,
  OwnerDisabledError,
  OwnerRequiredError,
  OwnerAlreadyExistsError,
  OwnerNotFoundError,
  OwnerArchivedError,
  PutawayDirectedError,
  PutawayNoSlotError,
  CarrierDisabledError,
  CarrierAlreadyExistsError,
  CarrierNotFoundError,
  CarrierServiceTypeError,
  CarrierOrderError,
  CarrierRequiredError,
  ShipmentNotFoundError,
  ZoneDisabledError,
  ZoneAlreadyExistsError,
  ZoneNotFoundError,
  ZoneKindError,
  ZoneWarehouseMismatchError,
  ZoneOccupiedError,
  ZoneUseError,
  ZoneKindDisabledError,
  PriceDisabledError,
  PriceInvalidError,
  SerialDisabledError,
  SerialRequiredError,
  SerialNotTrackedError,
  SerialCountError,
  SerialNotFoundError,
  SerialAlreadyInStockError,
  SerialDuplicateError,
  SerialStockError,
  LpnDisabledError,
  LpnAlreadyExistsError,
  LpnNotFoundError,
  LpnPackedError,
  LpnPickError,
  PickingNotFoundError,
  PickingExistsError,
  PickingNotOpenError,
  PickingIncompleteError,
  PickingCloseSplitError,
  PickingOverPickError,
  PickingOrderStateError,
  PickingLineNotFoundError,
  PickingNoOrdersError,
  PickingSubstitutionError,
  PickingStillOpenError,
  PickingRequiredError,
  PutawayRequiredError,
  QcRequiredError,
  QcResultError,
  WaveRequiredError,
  WaveBatchRequiredError,
  WaveBatchPickError,
  ReleaseDisabledError,
  ReleaseRequiredError,
  ReleaseRunRequiredError,
  ReleaseShortError,
  ReleaseStateError,
  ReleaseOrderError,
  ReleasePartialError,
  Gs1DisabledError,
  Gs1ExistsError,
  Gs1CodeError,
  Gs1BarcodeConflictError,
  PackagingDisabledError,
  PackagingLevelError,
  PackagingCartonError,
  WaveDisabledError,
  WaveNotFoundError,
  WaveExistsError,
  WaveNoOrdersError,
  WaveOrderStateError,
  WaveOrderTakenError,
  WaveNotOpenError,
  WaveMembersMovedError,
  WavePickUnavailableError,
  WaveEffectSplitError,
  BatchDisabledError,
  BatchNotFoundError,
  BatchExistsError,
  BatchNoOrdersError,
  BatchOrderStateError,
  BatchOrderTakenError,
  BatchWaveConflictError,
  BatchNotOpenError,
  BatchMembersMovedError,
  BatchPickUnavailableError,
  BatchEffectSplitError,
  BatchTooManyError,
  BatchRequiredError,
  BatchPickError,
  ReviewRequiredError,
  PackRequiredError,
  LoadRequiredError,
  PutawayCapacityError,
  TransferNotFoundError,
  TransferExistsError,
  TransferStateError,
  TransferNoLinesError,
  ScrapNotFoundError,
  ScrapExistsError,
  ScrapStateError,
  ScrapNoLinesError,
  StocktakeLocationLockedError,
} from './errors.js';

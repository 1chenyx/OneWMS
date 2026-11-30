import { agentApi } from './agent-api';
import { integrationApi } from './integrations-api';
import { memoryApi } from './memory-api';
import { profileApi } from './profile-api';
import { settingsApi } from './settings-api';
import { uiApi } from './ui-api';
import { wmsApi } from './wms-api';

/**
 * 前端 HTTP API 组合入口：各领域端点独立实现，这里保持既有导入路径与 api 形状。
 * 契约类型直接 type-import @one/core 或镜像 HTTP/SSE 结构，不引入服务端运行时。
 */
export const api = {
  ...wmsApi,
  ...profileApi,
  ...settingsApi,
  ...agentApi,
  ...memoryApi,
  ...uiApi,
  ...integrationApi,
};

export { ApiError } from './request';
/** SKU 展示名的两个纯函数（名称 + 规格），组件统一从 client 入口拿 */
export { skuLabel, variantLabel } from './wms-api';
export {
  answerChatAsk,
  clearChatThreads,
  deleteChatThread,
  listChatThreads,
  resumeChatThread,
  saveChatThread,
  streamChatMessage,
} from './chat-api';
export type {
  ChatAttachmentChip,
  ChatAttachmentPayload,
  ChatInvocation,
  ChatStreamEvent,
  ChatThreadDetail,
  ChatThreadSummary,
  ChatThreadTurn,
} from './chat-api';
export type { ConfirmResponse } from './profile-api';
export type {
  DynListQuery,
  DynRow,
  ToolInvokeDone,
  ToolInvokePending,
  ToolInvokeResult,
  UiPageDescriptor,
  UiPageField,
  UiPageRecord,
} from './ui-api';
export type {
  AddSyncPeerResult,
  BackupCreateResult,
  BackupEntry,
  BackupListResult,
  ConnectionView,
  LanAddressResult,
  MigrationImportResult,
  NodeHello,
  PlatformLoginResult,
  PlatformMe,
  RemoveSyncPeerResult,
  RestoreBackupResult,
  SyncPeerRecord,
  SyncPeersResult,
  SyncRoundResult,
} from './settings-api';
export type {
  AgentCatalog,
  AgentDef,
  AiConfigInput,
  AiConfigStatus,
  AiProfilePublic,
  AiProfileWrite,
  AiTestResult,
} from './agent-api';
export type {
  MemoryConsolidateResult,
  MemoryConsolidateScopeResult,
  MemoryHistoryEntry,
  MemoryLedgerResponse,
  MemoryRewriteInput,
  MemoryScope,
  MemorySection,
  MemorySettings,
  ResidentMemory,
} from './memory-api';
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
  ExpiryBatchRow,
  ExpiryBoard,
  ExpiryLevel,
  FlowTrendPoint,
  Hold,
  InventoryBucketRow,
  InventoryListPage,
  InventoryRow,
  InventorySliceDetail,
  InventorySlicePage,
  InventorySliceRow,
  InventorySliceView,
  LedgerRow,
  Location,
  LocationDistribution,
  Warehouse,
  Carrier,
  Shipment,
  ShipmentTrack,
  ReleaseGapLine,
  ReleaseOrderView,
  ReleaseRunResult,
  Gs1ParseResult,
  SkuPackLevel,
  PackagingLevelInput,
  Carton,
  CartonInput,
  CartonSuggestion,
  Zone,
  SerialRow,
  LpnRow,
  LpnStock,
  LpnStockLine,
  NumberingPlaceView,
  NumberingView,
  Order,
  OrderLine,
  ReplenishmentSuggestion,
  ReportCatalog,
  ReportDraft,
  ReportGrainInfo,
  ReportRunPage,
  ReportSection,
  StoredReport,
  ReturnableLine,
  ReturnableView,
  OrderStateCount,
  Partner,
  Picking,
  Product,
  ProductSpecDim,
  WaveDetail,
  WaveSummary,
  WaveWalkLine,
  PickingLine,
  Sku,
  SkuPackage,
  Stocktake,
  StocktakeCloseResult,
  StocktakeDetail,
  StocktakeLine,
  Transfer,
  TransferDetail,
  TransferDetailLine,
  Scrap,
  ScrapDetail,
  ScrapDetailLine,
} from './wms-api';

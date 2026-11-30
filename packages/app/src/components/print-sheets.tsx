import type { ReactNode } from 'react';
import type { ProfileSnapshot } from '@one/core';
import { useProfileSnapshot } from '../api/hooks';
import type { Order, Picking, ScrapDetail, StocktakeDetail, TransferDetail, WaveDetail } from '../api/client';
import { fmtMoney, fmtPrice, fmtQty, fmtQtyEntered, orderAmount } from '../lib/format';
import { formatPrintTime, orderPrintKind, printPage, readTemplate, type PrintDoc, type PrintKind } from '../lib/print-template';
import { DocumentSheet } from './print-template-view';
import { PrintPreviewModal, PrintRoot, PrintStyle, usePrintSession } from './print-preview';

/** 出入库单纸张标题。弹窗标题和纸面抬头共用，避免两处文案漂移。 */
export function orderPrintTitle(order: Order): string {
  const name =
    order.returnOfOrderNo
      ? order.direction === 'in' ? '客退单' : '退供单'
      : order.direction === 'in' && order.state === 'announced' ? '到货预报'
      : order.direction === 'in' ? '入库单' : '出库单';
  return `${name} ${order.orderNo}`;
}

/** 拣货单纸张标题。 */
export function pickingPrintTitle(picking: Picking): string {
  return `拣货单 ${picking.pickingNo}`;
}

function pickingStateLabel(state: string): string {
  if (state === 'created') return '拣货中';
  if (state === 'closed') return '已关单';
  return '已取消';
}

const ORDER_STATE: Record<string, string> = {
  created: '已创建',
  received: '已收货',
  picking: '拣货中',
  shipped: '已发货',
  done: '已完成',
  canceled: '已取消',
};

function workflowState(snapshot: ProfileSnapshot | undefined, workflowId: string, state: string): string {
  const label = snapshot?.workflows[workflowId]?.states?.find((item) => item.id === state)?.label;
  return label ?? ORDER_STATE[state] ?? state;
}

export function orderToPrintDoc(order: Order, stateLabel: string): PrintDoc {
  const total = orderAmount(order.lines);
  return {
    fields: {
      title: orderPrintTitle(order),
      orderNo: order.orderNo,
      createdAt: formatPrintTime(order.createdAt),
      state: stateLabel,
      partnerName: order.partnerName ?? '',
      partnerCode: order.partnerCode ?? '',
      returnOfOrderNo: order.returnOfOrderNo ?? '',
      expectedAt: order.expectedAt ?? '',
      note: order.note ?? '',
    },
    lines: order.lines.map((line) => ({
      skuCode: line.skuCode,
      name: line.name,
      quantity: fmtQtyEntered(line),
      unitPrice: typeof line.unitPrice === 'number' ? fmtPrice(line.unitPrice) : '',
      amount: typeof line.amount === 'number' ? fmtMoney(line.amount) : '',
      batchNo: line.batchNo ?? '-',
      batchExpiryDate: line.batchExpiryDate ?? '-',
      locationCode: line.locationCode ?? '-',
      serials: line.serials && line.serials.length > 0 ? line.serials.join('、') : '',
    })),
    totals: { amount: total == null ? '' : `${fmtMoney(total)}（单价按基本单位）` },
  };
}

export function pickingToPrintDoc(picking: Picking): PrintDoc {
  return {
    fields: {
      title: pickingPrintTitle(picking),
      pickingNo: picking.pickingNo,
      orderNos: [...new Set(picking.lines.map((line) => line.orderNo))].join('、') || '-',
      createdAt: formatPrintTime(picking.createdAt),
      state: pickingStateLabel(picking.state),
      note: picking.note ?? '',
    },
    lines: picking.lines.map((line) => {
      const pallets = (line.lpns?.length ? line.lpns : line.suggestedLpns) ?? [];
      const palletText = pallets.map((row) => row.lpnCode).join('、');
      return {
        mark: '□',
        skuCode: line.skuCode,
        skuName: line.skuName,
        suggestedLocationCode: palletText ? `${line.suggestedLocationCode}（${palletText}）` : line.suggestedLocationCode,
        suggestedBatchNo: line.suggestedBatchNo,
        qtyToPick: fmtQty(line.qtyToPick, line.unit),
        pickedQty: fmtQty(line.pickedQty, line.unit),
        orderNo: line.orderNo,
      };
    }),
    totals: {},
  };
}

/** 出入库单纸面。版式来自打印设置，没改过就用内置。 */
export function OrderPrintSheet({ order }: { order: Order }) {
  const snapshot = useProfileSnapshot();
  const template = readTemplate(snapshot.data?.modules['core.wms']?.settings, orderPrintKind(order));
  const stateLabel = workflowState(snapshot.data, order.direction === 'in' ? 'inbound' : 'outbound', order.state);
  return <DocumentSheet template={template} doc={orderToPrintDoc(order, stateLabel)} />;
}

function placeName(code: string | null | undefined): string {
  return !code || code === 'DEFAULT' ? '默认库位' : code;
}

function batchName(code: string | null | undefined): string {
  return !code || code === 'DEFAULT' ? '未指定批次' : code;
}

const WAVE_STATE: Record<string, string> = { open: '待拣', picking: '已放拣货', canceled: '已取消' };
const STOCKTAKE_STATE: Record<string, string> = { created: '盘点中', closed: '已关单', canceled: '已取消' };
const TRANSFER_STATE: Record<string, string> = { created: '新建', inTransit: '在途', completed: '已完成', canceled: '已取消' };
const SCRAP_STATE: Record<string, string> = { created: '待确认', confirmed: '已确认', canceled: '已取消' };

export function wavePrintTitle(wave: WaveDetail): string {
  return `波次 ${wave.waveNo}`;
}

export function waveToPrintDoc(wave: WaveDetail): PrintDoc {
  return {
    fields: {
      title: wavePrintTitle(wave),
      waveNo: wave.waveNo,
      orderNos: wave.orders.map((order) => order.orderNo).join('、'),
      pickingNo: wave.pickingNo ?? '',
      createdAt: formatPrintTime(wave.createdAt),
      state: WAVE_STATE[wave.state] ?? wave.state,
      note: wave.note ?? '',
    },
    lines: wave.walk.map((line) => ({
      locationCode: placeName(line.locationCode),
      skuCode: line.skuCode,
      skuName: line.skuName,
      batchNo: batchName(line.batchNo),
      quantity: fmtQty(line.quantity, line.unit),
      orderDetail: line.orders.map((order) => `${order.orderNo} ${fmtQty(order.quantity, line.unit)}`).join('、'),
    })),
    totals: {},
  };
}

export function WavePrintSheet({ wave }: { wave: WaveDetail }) {
  const snapshot = useProfileSnapshot();
  return <DocumentSheet template={readTemplate(snapshot.data?.modules['core.wms']?.settings, 'wave')} doc={waveToPrintDoc(wave)} />;
}

export function stocktakePrintTitle(doc: StocktakeDetail): string {
  return `盘点单 ${doc.stocktakeNo}`;
}

export function stocktakeToPrintDoc(doc: StocktakeDetail): PrintDoc {
  const scope = doc.scope === '全场' ? '全场' : doc.scope.join('、');
  return {
    fields: {
      title: stocktakePrintTitle(doc),
      stocktakeNo: doc.stocktakeNo,
      createdAt: formatPrintTime(doc.createdAt),
      state: STOCKTAKE_STATE[doc.state] ?? doc.state,
      scope,
      progress: `${doc.countedCount}/${doc.lineCount}`,
      note: doc.note ?? '',
    },
    lines: doc.lines.map((line) => ({
      skuCode: line.skuCode,
      name: line.name,
      locationCode: placeName(line.locationCode),
      batchNo: batchName(line.batchNo),
      expectedQty: fmtQty(line.expectedQty, line.unit),
      countedQty: line.countedQty == null ? '________' : fmtQty(line.countedQty, line.unit),
      delta: line.delta == null ? '________' : signedQty(line.delta, line.unit),
    })),
    totals: {},
  };
}

function signedQty(qty: number, unit: string | null): string {
  const body = fmtQty(Math.abs(qty), unit);
  if (qty > 0) return `+${body}`;
  if (qty < 0) return `-${body}`;
  return body;
}

export function StocktakePrintSheet({ doc }: { doc: StocktakeDetail }) {
  const snapshot = useProfileSnapshot();
  return <DocumentSheet template={readTemplate(snapshot.data?.modules['core.wms']?.settings, 'stocktake')} doc={stocktakeToPrintDoc(doc)} />;
}

export function transferPrintTitle(doc: TransferDetail): string {
  return `调拨单 ${doc.transferNo}`;
}

export function transferToPrintDoc(doc: TransferDetail): PrintDoc {
  return {
    fields: {
      title: transferPrintTitle(doc),
      transferNo: doc.transferNo,
      createdAt: formatPrintTime(doc.createdAt),
      state: TRANSFER_STATE[doc.state] ?? doc.state,
      fromWarehouse: doc.fromWarehouse ?? '',
      toWarehouse: doc.toWarehouse ?? '',
      note: doc.note ?? '',
    },
    lines: doc.lines.map((line) => ({
      skuCode: line.skuCode,
      name: line.name,
      fromLocationCode: placeName(line.fromLocationCode),
      toLocationCode: placeName(line.toLocationCode),
      batchNo: batchName(line.batchNo),
      quantity: fmtQty(line.quantity, line.unit),
    })),
    totals: {},
  };
}

export function TransferPrintSheet({ doc }: { doc: TransferDetail }) {
  const snapshot = useProfileSnapshot();
  return <DocumentSheet template={readTemplate(snapshot.data?.modules['core.wms']?.settings, 'transfer')} doc={transferToPrintDoc(doc)} />;
}

export function scrapPrintTitle(doc: ScrapDetail): string {
  return `报损单 ${doc.scrapNo}`;
}

export function scrapToPrintDoc(doc: ScrapDetail): PrintDoc {
  return {
    fields: {
      title: scrapPrintTitle(doc),
      scrapNo: doc.scrapNo,
      createdAt: formatPrintTime(doc.createdAt),
      state: SCRAP_STATE[doc.state] ?? doc.state,
      note: doc.note ?? '',
    },
    lines: doc.lines.map((line) => ({
      skuCode: line.skuCode,
      name: line.name,
      locationCode: placeName(line.locationCode),
      batchNo: batchName(line.batchNo),
      quantity: fmtQty(line.quantity, line.unit),
    })),
    totals: {},
  };
}

export function ScrapPrintSheet({ doc }: { doc: ScrapDetail }) {
  const snapshot = useProfileSnapshot();
  return <DocumentSheet template={readTemplate(snapshot.data?.modules['core.wms']?.settings, 'scrap')} doc={scrapToPrintDoc(doc)} />;
}

/** 详情里的预览和真正打印。打印根放在页面上，不放进另一层弹窗。 */
export function DocumentPrintHost<T extends { id: string }>({
  rootId,
  kind,
  preview,
  onClose,
  title,
  renderDoc,
}: {
  rootId: string;
  kind: PrintKind;
  preview: T | null;
  onClose: () => void;
  title: (doc: T) => string;
  renderDoc: (doc: T) => ReactNode;
}) {
  const snapshot = useProfileSnapshot();
  const session = usePrintSession<T>();
  return (
    <>
      {preview ? (
        <PrintPreviewModal
          open
          title={title(preview)}
          index={0}
          total={1}
          onIndexChange={() => {}}
          onClose={onClose}
          onPrint={() => session.printNow([preview])}
        >
          {renderDoc(preview)}
        </PrintPreviewModal>
      ) : null}
      <PrintRoot id={rootId} docs={session.printDocs} renderDoc={renderDoc} />
      <PrintStyle rootId={rootId} paper={printPage(readTemplate(snapshot.data?.modules['core.wms']?.settings, kind))} />
    </>
  );
}

/** 拣货单纸面。行按版式里的排序字段排，内置版式按建议库位。 */
export function PickingPrintSheet({ picking }: { picking: Picking }) {
  const snapshot = useProfileSnapshot();
  const template = readTemplate(snapshot.data?.modules['core.wms']?.settings, 'picking');
  return <DocumentSheet template={template} doc={pickingToPrintDoc(picking)} />;
}

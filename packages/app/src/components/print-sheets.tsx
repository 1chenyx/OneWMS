import type { ProfileSnapshot } from '@one/core';
import { useProfileSnapshot } from '../api/hooks';
import type { Order, Picking } from '../api/client';
import { fmtMoney, fmtPrice, fmtQty, fmtQtyEntered, orderAmount } from '../lib/format';
import { formatPrintTime, readTemplate, type PrintDoc } from '../lib/print-template';
import { DocumentSheet } from './print-template-view';

/** 出入库单纸张标题。弹窗标题和纸面抬头共用，避免两处文案漂移。 */
export function orderPrintTitle(order: Order): string {
  return `${order.direction === 'in' ? '入库单' : '出库单'} ${order.orderNo}`;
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
    lines: picking.lines.map((line) => ({
      mark: '□',
      skuCode: line.skuCode,
      skuName: line.skuName,
      suggestedLocationCode: line.suggestedLocationCode,
      suggestedBatchNo: line.suggestedBatchNo,
      qtyToPick: fmtQty(line.qtyToPick, line.unit),
      pickedQty: fmtQty(line.pickedQty, line.unit),
      orderNo: line.orderNo,
    })),
    totals: {},
  };
}

/** 出入库单纸面。版式来自打印设置，没改过就用内置。 */
export function OrderPrintSheet({ order }: { order: Order }) {
  const snapshot = useProfileSnapshot();
  const kind = order.direction === 'in' ? 'order.in' : 'order.out';
  const template = readTemplate(snapshot.data?.modules['core.wms']?.settings, kind);
  const stateLabel = workflowState(snapshot.data, order.direction === 'in' ? 'inbound' : 'outbound', order.state);
  return <DocumentSheet template={template} doc={orderToPrintDoc(order, stateLabel)} />;
}

/** 拣货单纸面。行按版式里的排序字段排，内置版式按建议库位。 */
export function PickingPrintSheet({ picking }: { picking: Picking }) {
  const snapshot = useProfileSnapshot();
  const template = readTemplate(snapshot.data?.modules['core.wms']?.settings, 'picking');
  return <DocumentSheet template={template} doc={pickingToPrintDoc(picking)} />;
}

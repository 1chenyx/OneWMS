import { randomUUID } from 'node:crypto';
import type { ToolDefinition } from '@one/core';
import { WMS_EVENT_TYPES } from '../events/catalog.js';
import {
  CarrierAlreadyExistsError,
  CarrierNotFoundError,
  CarrierOrderError,
  CarrierRequiredError,
  CarrierServiceTypeError,
  OrderNotFoundError,
  ShipmentNotFoundError,
} from '../errors.js';
import { applyOrderTransition } from './order-tools.js';
import { assertCarrierEnabled, carrierRequiredOnShip, listCarriers, listShipments } from '../queries/carrier-queries.js';
import { def, type WorkspaceResolver } from './tool-def.js';

const SERVICE_TYPES = ['express', 'line', 'pickup'] as const;
type ServiceType = (typeof SERVICE_TYPES)[number];
const TRACK_NODES = ['picked_up', 'in_transit', 'signed'] as const;
type TrackNode = (typeof TRACK_NODES)[number];

function text(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim() : '';
}

function optionalText(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  const value = text(raw);
  if (!value) throw new Error('TOOL_REJECTED: 文字不能是空的（不改就别传）');
  return value;
}

/** 键没传就跳过。传了空字符串则拒绝，避免把「清空」和「不改」混在一起。 */
function readOptionalText(source: object, key: string): string | undefined {
  if (!Object.hasOwn(source, key)) return undefined;
  const raw = (source as Record<string, unknown>)[key];
  if (raw === undefined || raw === null) return undefined;
  return optionalText(raw);
}

function serviceTypeOf(raw: unknown): ServiceType {
  const value = text(raw);
  if ((SERVICE_TYPES as readonly string[]).includes(value)) return value as ServiceType;
  throw new CarrierServiceTypeError();
}

function packageCountOf(raw: unknown): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0) {
    throw new Error('TOOL_REJECTED: packageCount 要是不小于 0 的整数');
  }
  return raw;
}

function weightOf(raw: unknown): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) {
    throw new Error('TOOL_REJECTED: grossWeight 要是不小于 0 的数字');
  }
  const quantized = Math.round(raw * 1000) / 1000;
  if (Math.abs(quantized - raw) > 1e-9) throw new Error('TOOL_REJECTED: grossWeight 最多 3 位小数');
  return quantized;
}

function outboundOrder(ws: ReturnType<WorkspaceResolver>, orderNo: string) {
  const order = ws.orders.byNo(orderNo);
  if (!order) throw new OrderNotFoundError(orderNo);
  if (order.direction !== 'out') throw new CarrierOrderError(`只有出库单可以登记承运商：${orderNo}`);
  if (order.state === 'canceled') throw new CarrierOrderError(`出库单 ${orderNo} 已取消，不能登记运单`);
  return order;
}

/**
 * 承运商档案和出库运单。不改发货本身的库存动作。
 * 工具不进 core.wms 的 tools 数组。
 */
export function createCarrierTools(resolveWorkspace: WorkspaceResolver): ToolDefinition[] {
  const carrierCreate: ToolDefinition<{
    carrierCode: string;
    name: string;
    serviceType: string;
    settlement?: string;
    contact?: string;
    phone?: string;
    note?: string;
  }> = {
    id: 'wms.carrier.create',
    label: '创建承运商',
    description:
      '创建承运商档案。carrierCode 全库唯一。serviceType 取 express 快递、line 专线、pickup 自提，创建后不能改。settlement、contact、phone、note 可选。停用 module.carrier 后本工具拒绝。',
    permission: 'write',
    parameters: {
      type: 'object',
      properties: {
        carrierCode: { type: 'string', description: '承运商编码，全库唯一' },
        name: { type: 'string', description: '名称' },
        serviceType: { type: 'string', enum: ['express', 'line', 'pickup'], description: 'express 快递、line 专线、pickup 自提' },
        settlement: { type: 'string', description: '结算方式，如 月结 / 票结 / 到付' },
        contact: { type: 'string', description: '联系人' },
        phone: { type: 'string', description: '电话' },
        note: { type: 'string', description: '备注' },
      },
      required: ['carrierCode', 'name', 'serviceType'],
    },
    handler: (params, ctx) => {
      const ws = resolveWorkspace(ctx.workspaceId);
      ws.sync();
      assertCarrierEnabled(ws);
      const carrierCode = text(params.carrierCode);
      const name = text(params.name);
      if (!carrierCode) throw new Error('TOOL_REJECTED: carrierCode 不能为空');
      if (!name) throw new Error('TOOL_REJECTED: name 不能为空');
      const serviceType = serviceTypeOf(params.serviceType);
      if (ws.carriers.byCode(carrierCode)) throw new CarrierAlreadyExistsError(carrierCode);
      const settlement = readOptionalText(params, 'settlement');
      const contact = readOptionalText(params, 'contact');
      const phone = readOptionalText(params, 'phone');
      const note = readOptionalText(params, 'note');
      const carrierId = randomUUID();
      ctx.appendEvent(WMS_EVENT_TYPES.carrierCreated, {
        carrierId,
        carrierCode,
        name,
        serviceType,
        ...(settlement ? { settlement } : {}),
        ...(contact ? { contact } : {}),
        ...(phone ? { phone } : {}),
        ...(note ? { note } : {}),
      });
      ws.sync();
      return { carrierId, carrierCode, name, serviceType };
    },
  };

  const carrierUpdate: ToolDefinition<{
    carrierCode: string;
    name?: string;
    serviceType?: string;
    settlement?: string;
    contact?: string;
    phone?: string;
    note?: string;
  }> = {
    id: 'wms.carrier.update',
    label: '更新承运商',
    description:
      '更新承运商的名称、结算方式、联系人、电话或备注。编码和种类不能改。不改的字段别传。停用 module.carrier 后本工具拒绝。',
    permission: 'write',
    parameters: {
      type: 'object',
      properties: {
        carrierCode: { type: 'string', description: '承运商编码' },
        name: { type: 'string', description: '新名称' },
        settlement: { type: 'string', description: '结算方式' },
        contact: { type: 'string', description: '联系人' },
        phone: { type: 'string', description: '电话' },
        note: { type: 'string', description: '备注' },
      },
      required: ['carrierCode'],
    },
    handler: (params, ctx) => {
      const ws = resolveWorkspace(ctx.workspaceId);
      ws.sync();
      assertCarrierEnabled(ws);
      if (Object.hasOwn(params, 'serviceType')) throw new Error('TOOL_REJECTED: 承运商种类创建后不能改');
      const carrierCode = text(params.carrierCode);
      const carrier = carrierCode ? ws.carriers.byCode(carrierCode) : undefined;
      if (!carrier) throw new CarrierNotFoundError(carrierCode || '(空)');
      const name = readOptionalText(params, 'name');
      const settlement = readOptionalText(params, 'settlement');
      const contact = readOptionalText(params, 'contact');
      const phone = readOptionalText(params, 'phone');
      const note = readOptionalText(params, 'note');
      const patch = {
        ...(name ? { name } : {}),
        ...(settlement ? { settlement } : {}),
        ...(contact ? { contact } : {}),
        ...(phone ? { phone } : {}),
        ...(note ? { note } : {}),
      };
      if (Object.keys(patch).length > 0) {
        ctx.appendEvent(WMS_EVENT_TYPES.carrierUpdated, {
          carrierId: carrier.id,
          carrierCode: carrier.carrierCode,
          ...patch,
        });
        ws.sync();
      }
      const next = ws.carriers.byCode(carrier.carrierCode)!;
      return {
        carrierCode: next.carrierCode,
        name: next.name,
        serviceType: next.serviceType,
        settlement: next.settlement,
        contact: next.contact,
        phone: next.phone,
        note: next.note,
      };
    },
  };

  const carrierQuery: ToolDefinition<Record<string, never>> = {
    id: 'wms.carrier.query',
    label: '承运商清单',
    description: '列出承运商档案。停用 module.carrier 后本工具拒绝。纯读，不产生事件。',
    permission: 'read',
    parameters: { type: 'object', properties: {}, required: [] },
    handler: (_params, ctx) => listCarriers(resolveWorkspace(ctx.workspaceId)),
  };

  const carrierAssign: ToolDefinition<{
    orderNo: string;
    carrierCode?: string;
    waybillNo?: string;
    packageCount?: number;
    grossWeight?: number;
  }> = {
    id: 'wms.carrier.assign',
    label: '登记运单',
    description:
      '给出库单登记承运商和运单号，不改变单据状态。装车前就可以登记，用来按承运商分车。已发货的单可以后补。入库单和已取消的单拒绝。停用 module.carrier 后本工具拒绝。',
    permission: 'write',
    parameters: {
      type: 'object',
      properties: {
        orderNo: { type: 'string', description: '出库单号' },
        carrierCode: { type: 'string', description: '承运商编码' },
        waybillNo: { type: 'string', description: '运单号' },
        packageCount: { type: 'integer', description: '件数' },
        grossWeight: { type: 'number', description: '毛重 kg，最多 3 位小数' },
      },
      required: ['orderNo'],
    },
    handler: (params, ctx) => {
      const ws = resolveWorkspace(ctx.workspaceId);
      ws.sync();
      assertCarrierEnabled(ws);
      const order = outboundOrder(ws, text(params.orderNo));
      return register(ws, ctx, order, params, false);
    },
  };

  const carrierShip: ToolDefinition<{
    orderNo: string;
    carrierCode?: string;
    waybillNo?: string;
    packageCount?: number;
    grossWeight?: number;
  }> = {
    id: 'wms.carrier.ship',
    label: '发货登记',
    description:
      '登记承运商、运单号、件数和毛重，并把出库单推进到已发货。已经发货的单只补登记，不再发第二次。requireCarrierOnShip 开着时承运商和运单号必填；关着可以后补。这一项不拦住 wms.order.transition 的原有发货。停用 module.carrier 后本工具拒绝。',
    permission: 'write',
    parameters: {
      type: 'object',
      properties: {
        orderNo: { type: 'string', description: '出库单号' },
        carrierCode: { type: 'string', description: '承运商编码' },
        waybillNo: { type: 'string', description: '运单号' },
        packageCount: { type: 'integer', description: '件数' },
        grossWeight: { type: 'number', description: '毛重 kg，最多 3 位小数' },
      },
      required: ['orderNo'],
    },
    handler: (params, ctx) => {
      const ws = resolveWorkspace(ctx.workspaceId);
      ws.sync();
      assertCarrierEnabled(ws);
      const order = outboundOrder(ws, text(params.orderNo));
      const existing = ws.carriers.byOrderId(order.id);
      const passedCarrier = readOptionalText(params, 'carrierCode');
      const passedWaybill = readOptionalText(params, 'waybillNo');
      packageCountOf(params.packageCount);
      weightOf(params.grossWeight);
      if (passedCarrier && !ws.carriers.byCode(passedCarrier)) throw new CarrierNotFoundError(passedCarrier);
      const carrierCode =
        passedCarrier ||
        (existing?.carrierId ? ws.carriers.carrierById(existing.carrierId)?.carrierCode : '') ||
        '';
      const waybillNo = passedWaybill || existing?.waybillNo || '';
      if (carrierRequiredOnShip(ws) && (!carrierCode || !waybillNo)) throw new CarrierRequiredError();
      if (order.state !== 'shipped' && order.state !== 'done') {
        applyOrderTransition(ws, ctx, { orderNo: order.orderNo, to: 'shipped' });
      }
      const current = ws.orders.byNo(order.orderNo);
      if (!current) throw new OrderNotFoundError(order.orderNo);
      return register(ws, ctx, current, params, true);
    },
  };

  const trackAdd: ToolDefinition<{ orderNo: string; node: string; note?: string }> = {
    id: 'wms.carrier.trackAdd',
    label: '登记轨迹',
    description:
      '给出库单的运单补一个轨迹节点：picked_up 揽收、in_transit 中转、signed 签收，可带备注。时间取当前。还没有运单就拒绝。停用 module.carrier 后本工具拒绝。',
    permission: 'write',
    parameters: {
      type: 'object',
      properties: {
        orderNo: { type: 'string', description: '出库单号' },
        node: { type: 'string', enum: ['picked_up', 'in_transit', 'signed'], description: '轨迹节点' },
        note: { type: 'string', description: '备注，如中转站名' },
      },
      required: ['orderNo', 'node'],
    },
    handler: (params, ctx) => {
      const ws = resolveWorkspace(ctx.workspaceId);
      ws.sync();
      assertCarrierEnabled(ws);
      const orderNo = text(params.orderNo);
      const order = outboundOrder(ws, orderNo);
      const shipment = ws.carriers.byOrderId(order.id);
      if (!shipment) throw new ShipmentNotFoundError(order.orderNo);
      const node = text(params.node);
      if (!(TRACK_NODES as readonly string[]).includes(node)) {
        throw new Error('TOOL_REJECTED: node 只能是 picked_up、in_transit 或 signed');
      }
      const note = params.note === undefined ? undefined : optionalText(params.note);
      ctx.appendEvent(WMS_EVENT_TYPES.shipmentTracked, {
        trackId: randomUUID(),
        shipmentId: shipment.id,
        orderId: order.id,
        orderNo: order.orderNo,
        node: node as TrackNode,
        ...(note ? { note } : {}),
      });
      ws.sync();
      return listShipments(ws, { orderNo: order.orderNo })[0];
    },
  };

  const carrierList: ToolDefinition<{ orderNo?: string; waybillNo?: string; carrierCode?: string }> = {
    id: 'wms.carrier.list',
    label: '查运单',
    description: '按出库单号、运单号或承运商查运单和轨迹。都不传就列出全部运单。停用 module.carrier 后本工具拒绝。纯读，不产生事件。',
    permission: 'read',
    parameters: {
      type: 'object',
      properties: {
        orderNo: { type: 'string', description: '出库单号' },
        waybillNo: { type: 'string', description: '运单号' },
        carrierCode: { type: 'string', description: '承运商编码' },
      },
      required: [],
    },
    handler: (params, ctx) => listShipments(resolveWorkspace(ctx.workspaceId), params),
  };

  function register(
    ws: ReturnType<WorkspaceResolver>,
    ctx: Parameters<ToolDefinition['handler']>[1],
    order: { id: string; orderNo: string },
    params: { carrierCode?: string; waybillNo?: string; packageCount?: number; grossWeight?: number },
    fromShip: boolean,
  ) {
    const carrierCode = readOptionalText(params, 'carrierCode');
    const carrier = carrierCode ? ws.carriers.byCode(carrierCode) : undefined;
    if (carrierCode && !carrier) throw new CarrierNotFoundError(carrierCode);
    const waybillNo = readOptionalText(params, 'waybillNo');
    const packageCount = packageCountOf(params.packageCount);
    const grossWeight = weightOf(params.grossWeight);
    const existing = ws.carriers.byOrderId(order.id);
    const hasField = carrier != null || Boolean(waybillNo) || packageCount !== undefined || grossWeight !== undefined;
    if (!hasField && !existing && !fromShip) {
      throw new Error('TOOL_REJECTED: 至少登记承运商、运单号、件数或毛重中的一项');
    }
    if (hasField) {
      ctx.appendEvent(WMS_EVENT_TYPES.shipmentRegistered, {
        shipmentId: existing?.id ?? randomUUID(),
        orderId: order.id,
        orderNo: order.orderNo,
        ...(carrier ? { carrierId: carrier.id } : {}),
        ...(waybillNo ? { waybillNo } : {}),
        ...(packageCount !== undefined ? { packageCount } : {}),
        ...(grossWeight !== undefined ? { grossWeight } : {}),
      });
      ws.sync();
    }
    const view = listShipments(ws, { orderNo: order.orderNo })[0];
    return view ?? { orderNo: order.orderNo, carrierCode: null, carrierName: null, waybillNo: null, packageCount: null, grossWeight: null, tracks: [] };
  }

  return [def(carrierCreate), def(carrierUpdate), def(carrierQuery), def(carrierAssign), def(carrierShip), def(trackAdd), def(carrierList)];
}

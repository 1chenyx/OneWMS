import type { WmsWorkspace } from '../wms.js';
import { CarrierDisabledError } from '../errors.js';

export function assertCarrierEnabled(ws: WmsWorkspace): void {
  if (ws.profile.getSnapshot().modules['module.carrier']?.enabled !== true) {
    throw new CarrierDisabledError();
  }
}

export function carrierRequiredOnShip(ws: WmsWorkspace): boolean {
  return ws.profile.getSnapshot().modules['module.carrier']?.settings?.requireCarrierOnShip === true;
}

const SERVICE_LABEL = { express: '快递', line: '专线', pickup: '自提' } as const;
const NODE_LABEL = { picked_up: '揽收', in_transit: '中转', signed: '签收' } as const;

export function listCarriers(ws: WmsWorkspace) {
  ws.sync();
  assertCarrierEnabled(ws);
  return ws.carriers.listCarriers().map((row) => ({
    carrierCode: row.carrierCode,
    name: row.name,
    serviceType: row.serviceType,
    serviceLabel: SERVICE_LABEL[row.serviceType],
    settlement: row.settlement,
    contact: row.contact,
    phone: row.phone,
    note: row.note,
  }));
}

export function listShipments(
  ws: WmsWorkspace,
  filter: { orderNo?: string; waybillNo?: string; carrierCode?: string } = {},
) {
  ws.sync();
  assertCarrierEnabled(ws);
  const orderNo = filter.orderNo?.trim();
  const waybillNo = filter.waybillNo?.trim();
  const carrierCode = filter.carrierCode?.trim();
  return ws.carriers
    .listShipments()
    .map((row) => {
      const carrier = row.carrierId ? ws.carriers.carrierById(row.carrierId) : undefined;
      return {
        orderNo: row.orderNo,
        carrierCode: carrier?.carrierCode ?? null,
        carrierName: carrier?.name ?? null,
        waybillNo: row.waybillNo,
        packageCount: row.packageCount,
        grossWeight: row.grossWeight,
        tracks: ws.carriers.tracksOf(row.id).map((track) => ({
          node: track.node,
          label: NODE_LABEL[track.node],
          note: track.note,
          at: track.createdAt,
        })),
      };
    })
    .filter((row) => {
      if (orderNo && row.orderNo !== orderNo) return false;
      if (waybillNo && row.waybillNo !== waybillNo) return false;
      if (carrierCode && row.carrierCode !== carrierCode) return false;
      return true;
    });
}

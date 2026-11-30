import type Database from 'better-sqlite3';
import type { EventEnvelope } from '@one/core';
import {
  WMS_EVENT_TYPES,
  type CarrierCreatedPayload,
  type CarrierUpdatedPayload,
  type ShipmentRegisteredPayload,
  type ShipmentTrackedPayload,
} from '../events/catalog.js';

/** 承运商档案。serviceType 创建后不变。 */
export interface CarrierRecord {
  readonly id: string;
  readonly carrierCode: string;
  readonly name: string;
  readonly serviceType: 'express' | 'line' | 'pickup';
  readonly settlement: string | null;
  readonly contact: string | null;
  readonly phone: string | null;
  readonly note: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** 一张出库单对应一条运单。没填的字段是 null。 */
export interface ShipmentRecord {
  readonly id: string;
  readonly orderId: string;
  readonly orderNo: string;
  readonly carrierId: string | null;
  readonly waybillNo: string | null;
  readonly packageCount: number | null;
  readonly grossWeight: number | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ShipmentTrackRecord {
  readonly id: string;
  readonly shipmentId: string;
  readonly orderId: string;
  readonly node: 'picked_up' | 'in_transit' | 'signed';
  readonly note: string | null;
  readonly createdAt: string;
}

interface CarrierRow {
  id: string;
  carrier_code: string;
  name: string;
  service_type: 'express' | 'line' | 'pickup';
  settlement: string | null;
  contact: string | null;
  phone: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
}

interface ShipmentRow {
  id: string;
  order_id: string;
  order_no: string;
  carrier_id: string | null;
  waybill_no: string | null;
  package_count: number | null;
  gross_weight: number | null;
  created_at: string;
  updated_at: string;
}

interface TrackRow {
  id: string;
  shipment_id: string;
  order_id: string;
  node: 'picked_up' | 'in_transit' | 'signed';
  note: string | null;
  created_at: string;
}

function carrierOf(row: CarrierRow): CarrierRecord {
  return {
    id: row.id,
    carrierCode: row.carrier_code,
    name: row.name,
    serviceType: row.service_type,
    settlement: row.settlement,
    contact: row.contact,
    phone: row.phone,
    note: row.note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function shipmentOf(row: ShipmentRow): ShipmentRecord {
  return {
    id: row.id,
    orderId: row.order_id,
    orderNo: row.order_no,
    carrierId: row.carrier_id,
    waybillNo: row.waybill_no,
    packageCount: row.package_count,
    grossWeight: row.gross_weight,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * 承运商和运单投影。运单不是库存。关掉模块后这些行还在。
 */
export class CarrierView {
  constructor(
    private readonly db: Database.Database,
    private readonly workspaceId: string,
  ) {}

  applyEvent(env: EventEnvelope): void {
    switch (env.type) {
      case WMS_EVENT_TYPES.carrierCreated: {
        const p = env.payload as CarrierCreatedPayload;
        if (this.#carrierById(p.carrierId)) return;
        this.db
          .prepare(
            `INSERT INTO wms_carrier
              (id, workspace_id, carrier_code, name, service_type, settlement, contact, phone, note, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            p.carrierId,
            this.workspaceId,
            p.carrierCode,
            p.name,
            p.serviceType,
            p.settlement ?? null,
            p.contact ?? null,
            p.phone ?? null,
            p.note ?? null,
            env.createdAt,
            env.createdAt,
          );
        break;
      }
      case WMS_EVENT_TYPES.carrierUpdated: {
        const p = env.payload as CarrierUpdatedPayload;
        this.db
          .prepare(
            `UPDATE wms_carrier
             SET name = COALESCE(?, name),
                 settlement = COALESCE(?, settlement),
                 contact = COALESCE(?, contact),
                 phone = COALESCE(?, phone),
                 note = COALESCE(?, note),
                 updated_at = ?
             WHERE workspace_id = ? AND id = ?`,
          )
          .run(
            p.name ?? null,
            p.settlement ?? null,
            p.contact ?? null,
            p.phone ?? null,
            p.note ?? null,
            env.createdAt,
            this.workspaceId,
            p.carrierId,
          );
        break;
      }
      case WMS_EVENT_TYPES.shipmentRegistered: {
        const p = env.payload as ShipmentRegisteredPayload;
        const existing = this.#shipmentByOrder(p.orderId);
        if (!existing) {
          this.db
            .prepare(
              `INSERT INTO wms_shipment
                (id, workspace_id, order_id, order_no, carrier_id, waybill_no, package_count, gross_weight, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .run(
              p.shipmentId,
              this.workspaceId,
              p.orderId,
              p.orderNo,
              p.carrierId ?? null,
              p.waybillNo ?? null,
              p.packageCount ?? null,
              p.grossWeight ?? null,
              env.createdAt,
              env.createdAt,
            );
          break;
        }
        this.db
          .prepare(
            `UPDATE wms_shipment
             SET carrier_id = COALESCE(?, carrier_id),
                 waybill_no = COALESCE(?, waybill_no),
                 package_count = COALESCE(?, package_count),
                 gross_weight = COALESCE(?, gross_weight),
                 updated_at = ?
             WHERE workspace_id = ? AND id = ?`,
          )
          .run(
            p.carrierId ?? null,
            p.waybillNo ?? null,
            p.packageCount ?? null,
            p.grossWeight ?? null,
            env.createdAt,
            this.workspaceId,
            existing.id,
          );
        break;
      }
      case WMS_EVENT_TYPES.shipmentTracked: {
        const p = env.payload as ShipmentTrackedPayload;
        if (this.#trackById(p.trackId)) return;
        this.db
          .prepare(
            `INSERT INTO wms_shipment_track
              (id, workspace_id, shipment_id, order_id, node, note, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(p.trackId, this.workspaceId, p.shipmentId, p.orderId, p.node, p.note ?? null, env.createdAt);
        break;
      }
    }
  }

  byCode(carrierCode: string): CarrierRecord | undefined {
    const row = this.db
      .prepare<unknown[], CarrierRow>(`SELECT * FROM wms_carrier WHERE workspace_id = ? AND carrier_code = ?`)
      .get(this.workspaceId, carrierCode) as CarrierRow | undefined;
    return row ? carrierOf(row) : undefined;
  }

  carrierById(id: string): CarrierRecord | undefined {
    const row = this.#carrierById(id);
    return row ? carrierOf(row) : undefined;
  }

  listCarriers(): CarrierRecord[] {
    const rows = this.db
      .prepare<unknown[], CarrierRow>(`SELECT * FROM wms_carrier WHERE workspace_id = ? ORDER BY carrier_code`)
      .all(this.workspaceId) as unknown as CarrierRow[];
    return rows.map(carrierOf);
  }

  byOrderId(orderId: string): ShipmentRecord | undefined {
    const row = this.#shipmentByOrder(orderId);
    return row ? shipmentOf(row) : undefined;
  }

  listShipments(): ShipmentRecord[] {
    const rows = this.db
      .prepare<unknown[], ShipmentRow>(
        `SELECT * FROM wms_shipment WHERE workspace_id = ? ORDER BY updated_at DESC, order_no`,
      )
      .all(this.workspaceId) as unknown as ShipmentRow[];
    return rows.map(shipmentOf);
  }

  tracksOf(shipmentId: string): ShipmentTrackRecord[] {
    const rows = this.db
      .prepare<unknown[], TrackRow>(
        `SELECT * FROM wms_shipment_track WHERE workspace_id = ? AND shipment_id = ? ORDER BY created_at, id`,
      )
      .all(this.workspaceId, shipmentId) as unknown as TrackRow[];
    return rows.map((row) => ({
      id: row.id,
      shipmentId: row.shipment_id,
      orderId: row.order_id,
      node: row.node,
      note: row.note,
      createdAt: row.created_at,
    }));
  }

  #carrierById(id: string): CarrierRow | undefined {
    return this.db
      .prepare<unknown[], CarrierRow>(`SELECT * FROM wms_carrier WHERE workspace_id = ? AND id = ?`)
      .get(this.workspaceId, id) as CarrierRow | undefined;
  }

  #shipmentByOrder(orderId: string): ShipmentRow | undefined {
    return this.db
      .prepare<unknown[], ShipmentRow>(`SELECT * FROM wms_shipment WHERE workspace_id = ? AND order_id = ?`)
      .get(this.workspaceId, orderId) as ShipmentRow | undefined;
  }

  #trackById(id: string): TrackRow | undefined {
    return this.db
      .prepare<unknown[], TrackRow>(`SELECT * FROM wms_shipment_track WHERE workspace_id = ? AND id = ?`)
      .get(this.workspaceId, id) as TrackRow | undefined;
  }
}

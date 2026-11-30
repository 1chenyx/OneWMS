import type Database from 'better-sqlite3';
import type { EventEnvelope } from '@one/core';
import { WMS_EVENT_TYPES, type SkuGtinBoundPayload } from '../events/catalog.js';

/**
 * 商品上的 GTIN。一个码只属于一个 SKU。
 * 停用 module.gs1 不删这些行。
 */

export interface GtinRecord {
  readonly id: string;
  readonly skuId: string;
  readonly gtin: string;
  readonly qtyPerCode: number;
}

interface GtinRow {
  id: string;
  sku_id: string;
  gtin: string;
  qty_per_code: number;
}

function rowToRecord(row: GtinRow): GtinRecord {
  return { id: row.id, skuId: row.sku_id, gtin: row.gtin, qtyPerCode: row.qty_per_code };
}

export class GtinView {
  constructor(
    private readonly db: Database.Database,
    private readonly workspaceId: string,
  ) {}

  applyEvent(env: EventEnvelope): void {
    if (env.type !== WMS_EVENT_TYPES.skuGtinBound) return;
    const payload = env.payload as SkuGtinBoundPayload;
    if (this.byGtin(payload.gtin)) return;
    this.db
      .prepare(
        `INSERT INTO wms_sku_gtin (id, workspace_id, sku_id, gtin, qty_per_code, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(payload.gtinId, this.workspaceId, payload.skuId, payload.gtin, payload.qtyPerCode, env.createdAt);
  }

  byGtin(gtin: string): GtinRecord | undefined {
    const row = this.db
      .prepare<unknown[], GtinRow>(
        `SELECT id, sku_id, gtin, qty_per_code FROM wms_sku_gtin WHERE workspace_id = ? AND gtin = ?`,
      )
      .get(this.workspaceId, gtin);
    return row ? rowToRecord(row) : undefined;
  }

  ofSku(skuId: string): GtinRecord[] {
    const rows = this.db
      .prepare<unknown[], GtinRow>(
        `SELECT id, sku_id, gtin, qty_per_code FROM wms_sku_gtin
         WHERE workspace_id = ? AND sku_id = ? ORDER BY created_at, gtin`,
      )
      .all(this.workspaceId, skuId) as unknown as GtinRow[];
    return rows.map(rowToRecord);
  }
}

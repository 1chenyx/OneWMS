import type Database from 'better-sqlite3';
import type { EventEnvelope } from '@one/core';
import {
  WMS_EVENT_TYPES,
  type PackagingCartonsSetPayload,
  type SkuPackLevelsSetPayload,
} from '../events/catalog.js';

/**
 * 包装层级上的尺寸和条码，以及纸箱型号。
 * 含量必须和商品上的包装换算一致，库存仍按基本单位记。
 * 停用 module.packaging 不删这些行。
 */

export interface PackLevelRecord {
  readonly id: string;
  readonly skuId: string;
  readonly name: string;
  readonly qtyPerLevel: number;
  readonly barcode: string | null;
  readonly lengthMm: number | null;
  readonly widthMm: number | null;
  readonly heightMm: number | null;
  readonly weightG: number | null;
}

export interface CartonRecord {
  readonly id: string;
  readonly cartonCode: string;
  readonly name: string;
  readonly lengthMm: number;
  readonly widthMm: number;
  readonly heightMm: number;
}

interface LevelRow {
  id: string;
  sku_id: string;
  name: string;
  qty_per_level: number;
  barcode: string | null;
  length_mm: number | null;
  width_mm: number | null;
  height_mm: number | null;
  weight_g: number | null;
}

interface CartonRow {
  id: string;
  carton_code: string;
  name: string;
  length_mm: number;
  width_mm: number;
  height_mm: number;
}

function levelOf(row: LevelRow): PackLevelRecord {
  return {
    id: row.id,
    skuId: row.sku_id,
    name: row.name,
    qtyPerLevel: row.qty_per_level,
    barcode: row.barcode,
    lengthMm: row.length_mm,
    widthMm: row.width_mm,
    heightMm: row.height_mm,
    weightG: row.weight_g,
  };
}

function cartonOf(row: CartonRow): CartonRecord {
  return {
    id: row.id,
    cartonCode: row.carton_code,
    name: row.name,
    lengthMm: row.length_mm,
    widthMm: row.width_mm,
    heightMm: row.height_mm,
  };
}

export class PackView {
  constructor(
    private readonly db: Database.Database,
    private readonly workspaceId: string,
  ) {}

  applyEvent(env: EventEnvelope): void {
    if (env.type === WMS_EVENT_TYPES.skuPackLevelsSet) {
      const payload = env.payload as SkuPackLevelsSetPayload;
      this.db
        .prepare(`DELETE FROM wms_sku_pack_level WHERE workspace_id = ? AND sku_id = ?`)
        .run(this.workspaceId, payload.skuId);
      const insert = this.db.prepare(
        `INSERT INTO wms_sku_pack_level (
           id, workspace_id, sku_id, name, qty_per_level, barcode,
           length_mm, width_mm, height_mm, weight_g
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const level of payload.levels) {
        insert.run(
          level.levelId,
          this.workspaceId,
          payload.skuId,
          level.name,
          level.qtyPerLevel,
          level.barcode ?? null,
          level.lengthMm ?? null,
          level.widthMm ?? null,
          level.heightMm ?? null,
          level.weightG ?? null,
        );
      }
      return;
    }
    if (env.type !== WMS_EVENT_TYPES.packagingCartonsSet) return;
    const payload = env.payload as PackagingCartonsSetPayload;
    this.db.prepare(`DELETE FROM wms_carton WHERE workspace_id = ?`).run(this.workspaceId);
    const insert = this.db.prepare(
      `INSERT INTO wms_carton (id, workspace_id, carton_code, name, length_mm, width_mm, height_mm)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const carton of payload.cartons) {
      insert.run(
        carton.cartonId,
        this.workspaceId,
        carton.cartonCode,
        carton.name,
        carton.lengthMm,
        carton.widthMm,
        carton.heightMm,
      );
    }
  }

  ofSku(skuId: string): PackLevelRecord[] {
    const rows = this.db
      .prepare<unknown[], LevelRow>(
        `SELECT id, sku_id, name, qty_per_level, barcode, length_mm, width_mm, height_mm, weight_g
         FROM wms_sku_pack_level
         WHERE workspace_id = ? AND sku_id = ?
         ORDER BY qty_per_level, name`,
      )
      .all(this.workspaceId, skuId) as unknown as LevelRow[];
    return rows.map(levelOf);
  }

  byBarcode(barcode: string): PackLevelRecord | undefined {
    const row = this.db
      .prepare<unknown[], LevelRow>(
        `SELECT id, sku_id, name, qty_per_level, barcode, length_mm, width_mm, height_mm, weight_g
         FROM wms_sku_pack_level WHERE workspace_id = ? AND barcode = ?`,
      )
      .get(this.workspaceId, barcode);
    return row ? levelOf(row) : undefined;
  }

  cartons(): CartonRecord[] {
    const rows = this.db
      .prepare<unknown[], CartonRow>(
        `SELECT id, carton_code, name, length_mm, width_mm, height_mm
         FROM wms_carton WHERE workspace_id = ? ORDER BY carton_code`,
      )
      .all(this.workspaceId) as unknown as CartonRow[];
    return rows.map(cartonOf);
  }
}

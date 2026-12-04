import type Database from 'better-sqlite3';
import type { EventEnvelope } from '@one/core';
import {
  WMS_EVENT_TYPES,
  type BatchCreatedPayload,
  type BatchStateChangedPayload,
} from '../events/catalog.js';

/**
 * 分播投影。wms_pick_batch / wms_pick_batch_order 只由 applyEvent 写。
 * 状态固定 open → picking / canceled，不进 Profile workflows。
 * 组批把多张出库单放进同一批，并记下格口；开始分播后再记下拣货单号。
 */

export interface BatchRecord {
  readonly id: string;
  readonly batchNo: string;
  /** open 待分播 / picking 已生成拣货单 / canceled 已取消 */
  readonly state: string;
  readonly note: string | null;
  readonly pickingNo: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface BatchOrderRecord {
  readonly orderId: string;
  readonly orderNo: string;
  readonly binNo: number;
}

interface BatchRow {
  id: string;
  batch_no: string;
  state: string;
  note: string | null;
  picking_no: string | null;
  created_at: string;
  updated_at: string;
}

function rowToRecord(row: BatchRow): BatchRecord {
  return {
    id: row.id,
    batchNo: row.batch_no,
    state: row.state,
    note: row.note,
    pickingNo: row.picking_no,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class BatchView {
  constructor(
    private readonly db: Database.Database,
    private readonly workspaceId: string,
  ) {}

  applyEvent(env: EventEnvelope): void {
    switch (env.type) {
      case WMS_EVENT_TYPES.batchCreated: {
        const p = env.payload as BatchCreatedPayload;
        if (this.#byIdRaw(p.batchId)) return;
        this.db
          .prepare(
            `INSERT INTO wms_pick_batch (id, workspace_id, batch_no, state, note, picking_no, created_at, updated_at)
             VALUES (?, ?, ?, 'open', ?, NULL, ?, ?)`,
          )
          .run(p.batchId, this.workspaceId, p.batchNo, p.note ?? null, env.createdAt, env.createdAt);
        const insertOrder = this.db.prepare(
          `INSERT INTO wms_pick_batch_order (id, workspace_id, batch_id, order_id, order_no, bin_no)
           VALUES (?, ?, ?, ?, ?, ?)`,
        );
        for (const order of p.orders) {
          insertOrder.run(
            `${p.batchId}:${order.orderId}`,
            this.workspaceId,
            p.batchId,
            order.orderId,
            order.orderNo,
            order.binNo,
          );
        }
        break;
      }
      case WMS_EVENT_TYPES.batchStateChanged: {
        const p = env.payload as BatchStateChangedPayload;
        if (!this.#byIdRaw(p.batchId)) return;
        this.db
          .prepare(
            `UPDATE wms_pick_batch SET state = ?, picking_no = COALESCE(?, picking_no), updated_at = ?
             WHERE workspace_id = ? AND id = ?`,
          )
          .run(p.to, p.pickingNo ?? null, env.createdAt, this.workspaceId, p.batchId);
        break;
      }
      default:
        break;
    }
  }

  byNo(batchNo: string): BatchRecord | undefined {
    const row = this.db
      .prepare(`SELECT * FROM wms_pick_batch WHERE workspace_id = ? AND batch_no = ?`)
      .get(this.workspaceId, batchNo) as BatchRow | undefined;
    return row ? rowToRecord(row) : undefined;
  }

  byId(id: string): BatchRecord | undefined {
    const row = this.#byIdRaw(id);
    return row ? rowToRecord(row) : undefined;
  }

  list(): BatchRecord[] {
    const rows = this.db
      .prepare(`SELECT * FROM wms_pick_batch WHERE workspace_id = ? ORDER BY updated_at DESC, batch_no`)
      .all(this.workspaceId) as BatchRow[];
    return rows.map(rowToRecord);
  }

  orders(batchId: string): BatchOrderRecord[] {
    const rows = this.db
      .prepare(
        `SELECT order_id, order_no, bin_no FROM wms_pick_batch_order
         WHERE workspace_id = ? AND batch_id = ? ORDER BY bin_no, order_no`,
      )
      .all(this.workspaceId, batchId) as { order_id: string; order_no: string; bin_no: number }[];
    return rows.map((row) => ({ orderId: row.order_id, orderNo: row.order_no, binNo: row.bin_no }));
  }

  /** 还没取消、并且包含这张出库单的分播批次。一张单同时只在一个这样的批次里。 */
  activeForOrder(orderId: string): BatchRecord | undefined {
    const row = this.db
      .prepare(
        `SELECT b.* FROM wms_pick_batch b
         JOIN wms_pick_batch_order o ON o.workspace_id = b.workspace_id AND o.batch_id = b.id
         WHERE b.workspace_id = ? AND o.order_id = ? AND b.state != 'canceled'
         LIMIT 1`,
      )
      .get(this.workspaceId, orderId) as BatchRow | undefined;
    return row ? rowToRecord(row) : undefined;
  }

  /** 还开着、等整批分播的那一批。 */
  openForOrder(orderId: string): BatchRecord | undefined {
    const batch = this.activeForOrder(orderId);
    return batch?.state === 'open' ? batch : undefined;
  }

  #byIdRaw(id: string): BatchRow | undefined {
    return this.db
      .prepare(`SELECT * FROM wms_pick_batch WHERE workspace_id = ? AND id = ?`)
      .get(this.workspaceId, id) as BatchRow | undefined;
  }
}

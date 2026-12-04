import type Database from 'better-sqlite3';
import type { EventEnvelope } from '@one/core';
import { WMS_EVENT_TYPES, type OwnerArchivedPayload, type OwnerCreatedPayload, type OwnerUpdatedPayload } from '../events/catalog.js';

export interface OwnerRecord {
  readonly id: string;
  readonly ownerCode: string;
  readonly name: string;
  readonly note: string | null;
  readonly status: 'active' | 'archived';
  readonly createdAt: string;
  readonly updatedAt: string;
}

interface OwnerRow {
  id: string;
  owner_code: string;
  name: string;
  note: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

function rowToRecord(row: OwnerRow): OwnerRecord {
  return {
    id: row.id,
    ownerCode: row.owner_code,
    name: row.name,
    note: row.note,
    status: row.status === 'archived' ? 'archived' : 'active',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class OwnerView {
  constructor(
    private readonly db: Database.Database,
    private readonly workspaceId: string,
  ) {}

  applyEvent(env: EventEnvelope): void {
    switch (env.type) {
      case WMS_EVENT_TYPES.ownerCreated: {
        const payload = env.payload as OwnerCreatedPayload;
        if (this.#byIdRaw(payload.ownerId)) return;
        this.db
          .prepare(
            `INSERT INTO wms_owner (id, workspace_id, owner_code, name, note, status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`,
          )
          .run(
            payload.ownerId,
            this.workspaceId,
            payload.ownerCode,
            payload.name,
            payload.note ?? null,
            env.createdAt,
            env.createdAt,
          );
        break;
      }
      case WMS_EVENT_TYPES.ownerUpdated: {
        const payload = env.payload as OwnerUpdatedPayload;
        this.db
          .prepare(
            `UPDATE wms_owner SET
               name = COALESCE(?, name),
               note = CASE WHEN ? = 1 THEN ? ELSE note END,
               updated_at = ?
             WHERE workspace_id = ? AND id = ?`,
          )
          .run(
            payload.name ?? null,
            Object.hasOwn(payload, 'note') ? 1 : 0,
            payload.note ?? null,
            env.createdAt,
            this.workspaceId,
            payload.ownerId,
          );
        break;
      }
      case WMS_EVENT_TYPES.ownerArchived: {
        const payload = env.payload as OwnerArchivedPayload;
        this.db
          .prepare(`UPDATE wms_owner SET status = ?, updated_at = ? WHERE workspace_id = ? AND id = ?`)
          .run(payload.status, env.createdAt, this.workspaceId, payload.ownerId);
        break;
      }
    }
  }

  byCode(ownerCode: string): OwnerRecord | undefined {
    const row = this.db
      .prepare<unknown[], OwnerRow>(`SELECT * FROM wms_owner WHERE workspace_id = ? AND owner_code = ?`)
      .get(this.workspaceId, ownerCode);
    return row ? rowToRecord(row) : undefined;
  }

  byId(id: string): OwnerRecord | undefined {
    const row = this.#byIdRaw(id);
    return row ? rowToRecord(row) : undefined;
  }

  list(): OwnerRecord[] {
    const rows = this.db
      .prepare<unknown[], OwnerRow>(`SELECT * FROM wms_owner WHERE workspace_id = ? ORDER BY owner_code`)
      .all(this.workspaceId) as unknown as OwnerRow[];
    return rows.map(rowToRecord);
  }

  #byIdRaw(id: string): OwnerRow | undefined {
    return this.db
      .prepare<unknown[], OwnerRow>(`SELECT * FROM wms_owner WHERE workspace_id = ? AND id = ?`)
      .get(this.workspaceId, id) as OwnerRow | undefined;
  }
}

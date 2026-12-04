import type { WmsWorkspace } from '../wms.js';
import { OwnerDisabledError } from '../errors.js';
import { ownerModuleOn } from '../state/owner-policy.js';
import type { OwnerRecord } from '../views/owner-view.js';

export function assertOwnerEnabled(ws: WmsWorkspace): void {
  ws.sync();
  if (!ownerModuleOn(ws)) throw new OwnerDisabledError();
}

export function listOwners(ws: WmsWorkspace): { owners: OwnerRecord[] } {
  assertOwnerEnabled(ws);
  return { owners: ws.owners.list() };
}

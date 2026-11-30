import type { WmsWorkspace } from '../wms.js';
import { StocktakeLocationLockedError } from '../errors.js';
import { codeOfLocation } from './inventory-policy.js';

/** 还在盘点中的单。关单和取消之后不再锁库位。 */
export function openStocktakes(ws: WmsWorkspace) {
  return ws.stocktakes.list().filter((row) => row.state === 'created');
}

/** 这个库位被哪张未关盘点单挡住。全场盘点挡住每一个库位。 */
export function lockingStocktake(ws: WmsWorkspace, locationId: string) {
  return openStocktakes(ws).find((row) => row.locationIds === null || row.locationIds.includes(locationId));
}

/** 这些库位只要有一个在盘，就拒绝改库存。 */
export function assertLocationsNotCounting(ws: WmsWorkspace, locationIds: readonly string[]): void {
  const seen = new Set<string>();
  for (const locationId of locationIds) {
    if (seen.has(locationId)) continue;
    seen.add(locationId);
    const hit = lockingStocktake(ws, locationId);
    if (hit) {
      throw new StocktakeLocationLockedError(`库位 ${codeOfLocation(ws, locationId)}`, hit.stocktakeNo);
    }
  }
}

/** 新盘点不能和未关的盘点重叠。全场和任何未关盘点都算重叠。 */
export function assertStocktakeScopeFree(ws: WmsWorkspace, locationIds: readonly string[] | null): void {
  const open = openStocktakes(ws);
  if (open.length === 0) return;
  if (locationIds === null) {
    throw new StocktakeLocationLockedError('全场', open[0]!.stocktakeNo);
  }
  assertLocationsNotCounting(ws, locationIds);
}

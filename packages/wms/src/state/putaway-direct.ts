import type { WmsWorkspace } from '../wms.js';
import { DEFAULT_LOCATION_ID } from '../events/catalog.js';
import { PutawayDirectedError, PutawayNoSlotError, ZoneUseError } from '../errors.js';
import { QTY_EPS, quantizeQty, resolveLocation } from './inventory-policy.js';
import { ownerIdOf, orderOwnerId } from './owner-policy.js';
import { assertZoneUse } from './zone-use.js';

export const PUTAWAY_RULES = ['fixed', 'consolidate', 'empty', 'fallback'] as const;
export type PutawayRuleId = (typeof PUTAWAY_RULES)[number];

const DEFAULT_ORDER: readonly PutawayRuleId[] = ['fixed', 'consolidate', 'empty', 'fallback'];

export interface PutawayRuleSettings {
  readonly directed: boolean;
  readonly ruleOrder: readonly PutawayRuleId[];
  readonly fixedEnabled: boolean;
  readonly consolidateEnabled: boolean;
  readonly consolidateSameBatch: boolean;
  readonly emptyEnabled: boolean;
  readonly emptyZoneCodes: readonly string[];
  readonly fallbackEnabled: boolean;
  readonly fallbackLocationCode: string;
}

export interface PutawaySuggestion {
  readonly skuId: string;
  readonly skuCode: string;
  readonly fromLocationId: string;
  readonly fromLocationCode: string;
  readonly batchNo: string;
  readonly quantity: number;
  readonly toLocationId: string;
  readonly toLocationCode: string;
  readonly rule: PutawayRuleId;
}

function flag(raw: Record<string, unknown>, key: string, fallback: boolean): boolean {
  if (raw[key] === undefined) return fallback;
  return raw[key] === true;
}

function zoneList(raw: unknown): string[] {
  if (typeof raw !== 'string') return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,，\s]+/)) {
    const code = part.trim();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    out.push(code);
  }
  return out;
}

/** 缺键按关着的定向上架、以及一组能用的默认规则。老库没这些键时行为与现在一致。 */
export function readPutawayRules(settings: Record<string, unknown> | undefined): PutawayRuleSettings {
  const raw = settings ?? {};
  return {
    directed: raw.directed === true,
    ruleOrder: parseRuleOrder(raw.ruleOrder),
    fixedEnabled: flag(raw, 'fixedEnabled', true),
    consolidateEnabled: flag(raw, 'consolidateEnabled', true),
    consolidateSameBatch: flag(raw, 'consolidateSameBatch', false),
    emptyEnabled: flag(raw, 'emptyEnabled', true),
    emptyZoneCodes: zoneList(raw.emptyZoneCodes),
    fallbackEnabled: flag(raw, 'fallbackEnabled', false),
    fallbackLocationCode: typeof raw.fallbackLocationCode === 'string' ? raw.fallbackLocationCode.trim() : '',
  };
}

export function parseRuleOrder(raw: unknown): PutawayRuleId[] {
  if (typeof raw !== 'string' || !raw.trim()) return [...DEFAULT_ORDER];
  const seen = new Set<string>();
  const out: PutawayRuleId[] = [];
  for (const part of raw.split(/[,，\s]+/)) {
    if (!(PUTAWAY_RULES as readonly string[]).includes(part) || seen.has(part)) continue;
    seen.add(part);
    out.push(part as PutawayRuleId);
  }
  return out.length > 0 ? out : [...DEFAULT_ORDER];
}

function rulesOf(ws: WmsWorkspace): PutawayRuleSettings {
  return readPutawayRules(ws.profile.getSnapshot().modules['module.putaway']?.settings);
}

function accepts(ws: WmsWorkspace, locationId: string, addQty: number): boolean {
  try {
    assertZoneUse(ws, locationId, 'putaway');
  } catch (error) {
    if (error instanceof ZoneUseError) return false;
    throw error;
  }
  const capacity = ws.locations.byId(locationId)?.capacity;
  if (capacity == null || capacity <= 0) return true;
  return ws.inventory.quantityAtLocation(locationId) + addQty <= capacity + QTY_EPS;
}

function codeOf(ws: WmsWorkspace, locationId: string): string {
  if (locationId === DEFAULT_LOCATION_ID) return DEFAULT_LOCATION_ID;
  return ws.locations.byId(locationId)?.locationCode ?? locationId;
}

interface Need {
  readonly skuId: string;
  readonly fromLocationId: string;
  readonly batchNo: string;
  readonly quantity: number;
  readonly ownerId: string;
}

function suggestSlot(ws: WmsWorkspace, rules: PutawayRuleSettings, need: Need): { locationId: string; rule: PutawayRuleId } | undefined {
  for (const rule of rules.ruleOrder) {
    const hit = matchRule(ws, rules, rule, need);
    if (hit) return { locationId: hit, rule };
  }
  return undefined;
}

function matchRule(ws: WmsWorkspace, rules: PutawayRuleSettings, rule: PutawayRuleId, need: Need): string | undefined {
  if (rule === 'fixed') {
    if (!rules.fixedEnabled) return undefined;
    const home = ws.skus.byId(need.skuId)?.putawayLocationId;
    if (!home) return undefined;
    return accepts(ws, home, need.quantity) ? home : undefined;
  }
  if (rule === 'consolidate') {
    if (!rules.consolidateEnabled) return undefined;
    const totals = new Map<string, number>();
    for (const row of ws.inventory.list()) {
      if (row.skuId !== need.skuId || row.quantity <= QTY_EPS) continue;
      if (ownerIdOf(row.ownerId) !== need.ownerId) continue;
      if (row.locationId === need.fromLocationId || row.locationId === DEFAULT_LOCATION_ID) continue;
      if (rules.consolidateSameBatch && row.batchNo !== need.batchNo) continue;
      totals.set(row.locationId, (totals.get(row.locationId) ?? 0) + row.quantity);
    }
    const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1] || codeOf(ws, a[0]).localeCompare(codeOf(ws, b[0])));
    return ranked.find(([locationId]) => accepts(ws, locationId, need.quantity))?.[0];
  }
  if (rule === 'empty') {
    if (!rules.emptyEnabled) return undefined;
    const occupied = new Set(
      ws.inventory.list().filter((row) => row.quantity > QTY_EPS).map((row) => row.locationId),
    );
    const zones = new Set(rules.emptyZoneCodes);
    const locations = ws.locations.list().slice().sort((a, b) => a.locationCode.localeCompare(b.locationCode));
    for (const location of locations) {
      if (occupied.has(location.id) || location.id === need.fromLocationId) continue;
      if (zones.size > 0) {
        const zone = location.zoneId ? ws.zones.byId(location.zoneId) : undefined;
        if (!zone || !zones.has(zone.zoneCode)) continue;
      }
      if (accepts(ws, location.id, need.quantity)) return location.id;
    }
    return undefined;
  }
  if (!rules.fallbackEnabled || !rules.fallbackLocationCode) return undefined;
  let locationId: string;
  try {
    locationId = resolveLocation(ws, rules.fallbackLocationCode).locationId;
  } catch {
    return undefined;
  }
  return accepts(ws, locationId, need.quantity) ? locationId : undefined;
}

/** 这张入库单还待上架的源桶，以及规则给出的目标。定向上架关着时返回空。 */
export function planDirectedPutaway(ws: WmsWorkspace, order: { id: string; orderNo: string; ownerId?: string }): PutawaySuggestion[] {
  const rules = rulesOf(ws);
  if (!rules.directed) return [];
  const ownerId = orderOwnerId(order);
  const needs = remainingShares(ws, order.id);
  const suggestions: PutawaySuggestion[] = [];
  for (const need of needs) {
    const slot = suggestSlot(ws, rules, { ...need, ownerId });
    const skuCode = ws.skus.byId(need.skuId)?.skuCode ?? need.skuId;
    if (!slot) {
      throw new PutawayNoSlotError(order.orderNo, skuCode, codeOf(ws, need.fromLocationId), need.batchNo);
    }
    suggestions.push({
      skuId: need.skuId,
      skuCode,
      fromLocationId: need.fromLocationId,
      fromLocationCode: codeOf(ws, need.fromLocationId),
      batchNo: need.batchNo,
      quantity: need.quantity,
      toLocationId: slot.locationId,
      toLocationCode: codeOf(ws, slot.locationId),
      rule: slot.rule,
    });
  }
  return suggestions;
}

function remainingShares(ws: WmsWorkspace, orderId: string): Omit<Need, 'ownerId'>[] {
  const movements = ws.inventory.movementsByOrder(orderId);
  const shares = new Map<string, { skuId: string; fromLocationId: string; batchNo: string; quantity: number }>();
  const add = (skuId: string, fromLocationId: string, batchNo: string, quantity: number) => {
    if (quantity <= QTY_EPS) return;
    const key = `${skuId}:${fromLocationId}:${batchNo}`;
    const prev = shares.get(key);
    if (prev) prev.quantity = quantizeQty(prev.quantity + quantity);
    else shares.set(key, { skuId, fromLocationId, batchNo, quantity: quantizeQty(quantity) });
  };
  if (movements.length > 0) {
    for (const row of movements) add(row.skuId, row.locationId, row.batchNo, row.net);
  } else {
    for (const line of ws.orders.lines(orderId)) add(line.skuId, line.locationId, line.batchNo, line.quantity);
  }
  return [...shares.values()];
}

export interface DirectedTarget {
  skuCode: string;
  fromLocationCode?: string;
  batchNo?: string;
  toLocationCode: string;
  quantity?: number;
}

/**
 * 定向上架开着时：不传目标就用系统建议里真正要搬的那些；
 * 传了目标则每一处都必须和对应源桶的建议库位、数量一致。
 */
export function directedTargets(
  orderNo: string,
  suggestions: readonly PutawaySuggestion[],
  given: readonly DirectedTarget[] | undefined,
): DirectedTarget[] | undefined {
  if (suggestions.length === 0) return given ? [...given] : undefined;
  const bySource = new Map(suggestions.map((row) => [`${row.skuCode}@${row.fromLocationCode}/${row.batchNo}`, row]));
  if (!given || given.length === 0) {
    return suggestions
      .filter((row) => row.toLocationId !== row.fromLocationId)
      .map((row) => ({
        skuCode: row.skuCode,
        fromLocationCode: row.fromLocationCode,
        batchNo: row.batchNo,
        toLocationCode: row.toLocationCode,
        quantity: row.quantity,
      }));
  }
  for (const target of given) {
    const from = target.fromLocationCode?.trim() || DEFAULT_LOCATION_ID;
    const batch = target.batchNo?.trim() || 'DEFAULT';
    const key = `${target.skuCode}@${from}/${batch}`;
    const suggestion = bySource.get(key);
    if (!suggestion || target.toLocationCode.trim() !== suggestion.toLocationCode) {
      throw new PutawayDirectedError(orderNo, target.skuCode, suggestion?.toLocationCode ?? '（无建议）', target.toLocationCode);
    }
    if (target.quantity !== undefined && Math.abs(target.quantity - suggestion.quantity) > QTY_EPS) {
      throw new PutawayDirectedError(orderNo, target.skuCode, suggestion.toLocationCode, target.toLocationCode);
    }
  }
  return [...given];
}

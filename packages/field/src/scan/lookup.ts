import { FieldApiError } from '../errors.js';
import { requestUrl } from '../url.js';

export interface FieldSkuHit {
  skuCode: string;
  name: string;
  barcode: string | null;
  status?: string;
  serialTracked: boolean;
}

export interface FieldLocationHit {
  locationCode: string;
  name: string;
  warehouseCode: string | null;
  warehouseName: string | null;
  zoneCode: string | null;
  zoneName: string | null;
  zoneKind: string | null;
  zoneKindLabel: string | null;
  capacity?: number;
}

/** 精确查询必须是长度 1 的裸数组。分页对象 { rows } 不算命中。 */
export function readExactRow(body: unknown): unknown | null {
  if (!Array.isArray(body) || body.length !== 1) return null;
  return body[0];
}

function asSku(row: unknown): FieldSkuHit | null {
  if (!row || typeof row !== 'object') return null;
  const rec = row as Record<string, unknown>;
  if (typeof rec.skuCode !== 'string' || typeof rec.name !== 'string') return null;
  const hit: FieldSkuHit = {
    skuCode: rec.skuCode,
    name: rec.name,
    barcode: typeof rec.barcode === 'string' ? rec.barcode : null,
    serialTracked: rec.serialTracked === true,
  };
  if (typeof rec.status === 'string') hit.status = rec.status;
  return hit;
}

function asLocation(row: unknown): FieldLocationHit | null {
  if (!row || typeof row !== 'object') return null;
  const rec = row as Record<string, unknown>;
  if (typeof rec.locationCode !== 'string') return null;
  const hit: FieldLocationHit = {
    locationCode: rec.locationCode,
    name: typeof rec.name === 'string' ? rec.name : '',
    warehouseCode: typeof rec.warehouseCode === 'string' ? rec.warehouseCode : null,
    warehouseName: typeof rec.warehouseName === 'string' ? rec.warehouseName : null,
    zoneCode: typeof rec.zoneCode === 'string' ? rec.zoneCode : null,
    zoneName: typeof rec.zoneName === 'string' ? rec.zoneName : null,
    zoneKind: typeof rec.zoneKind === 'string' ? rec.zoneKind : null,
    zoneKindLabel: typeof rec.zoneKindLabel === 'string' ? rec.zoneKindLabel : null,
  };
  if (typeof rec.capacity === 'number') hit.capacity = rec.capacity;
  return hit;
}

async function readResponse(res: Response): Promise<unknown> {
  const text = await res.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      body = null;
    }
  }
  if (!res.ok) {
    const record = body && typeof body === 'object' ? (body as { code?: unknown; message?: unknown }) : {};
    const code = typeof record.code === 'string' ? record.code : 'FIELD_HTTP';
    const message = typeof record.message === 'string' ? record.message : '没发出去，看完再试';
    throw new FieldApiError(code, message, res.status);
  }
  return body;
}

async function getJson(fetchImpl: typeof fetch, url: string): Promise<unknown> {
  let res: Response;
  try {
    res = await fetchImpl(url);
  } catch {
    throw new FieldApiError('FIELD_OFFLINE', '没发出去，看完再试', 0);
  }
  return readResponse(res);
}

async function postJson(fetchImpl: typeof fetch, url: string, payload: unknown): Promise<unknown> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new FieldApiError('FIELD_OFFLINE', '没发出去，看完再试', 0);
  }
  return readResponse(res);
}

/** 先条码，再编码。两步都未命中是 null。空字符串不发请求。 */
export async function lookupSku(
  baseUrl: string,
  raw: string,
  fetchImpl: typeof fetch = fetch,
): Promise<FieldSkuHit | null> {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const encoded = encodeURIComponent(trimmed);
  const byBarcode = asSku(readExactRow(await getJson(fetchImpl, requestUrl(baseUrl, `/api/skus?barcode=${encoded}`))));
  if (byBarcode) return byBarcode;
  return asSku(readExactRow(await getJson(fetchImpl, requestUrl(baseUrl, `/api/skus?skuCode=${encoded}`))));
}

/** POST /api/gs1/parse 的可用字段。手机不解析码，只消费服务端拆开的结果。 */
export interface Gs1ScanParse {
  kind: 'gs1' | 'plain' | 'invalid';
  reason?: string;
  gtin?: string;
  batchNo?: string;
  expiry?: string;
  countFromCode?: boolean;
  qtyPerCode?: number;
  quantity?: number;
  unit?: string;
  skuCode?: string;
  fresh?: boolean;
  archived?: boolean;
}

export interface ResolvedSkuScan {
  hit: FieldSkuHit | null;
  /** 解不开、新码、或码上没有商品码。有值时不要再当普通条码。 */
  message: string | null;
  parsed: Gs1ScanParse | null;
}

function textField(rec: Record<string, unknown>, key: string): string | undefined {
  return typeof rec[key] === 'string' ? rec[key] : undefined;
}

function asGs1(body: unknown): Gs1ScanParse {
  if (!body || typeof body !== 'object') return { kind: 'invalid', reason: '这个码解不开' };
  const rec = body as Record<string, unknown>;
  const kind = rec.kind === 'gs1' || rec.kind === 'plain' || rec.kind === 'invalid' ? rec.kind : 'invalid';
  const parsed: Gs1ScanParse = { kind };
  const reason = textField(rec, 'reason');
  const gtin = textField(rec, 'gtin');
  const batchNo = textField(rec, 'batchNo');
  const expiry = textField(rec, 'expiry');
  const unit = textField(rec, 'unit');
  const skuCode = textField(rec, 'skuCode');
  if (reason) parsed.reason = reason;
  if (gtin) parsed.gtin = gtin;
  if (batchNo) parsed.batchNo = batchNo;
  if (expiry) parsed.expiry = expiry;
  if (unit) parsed.unit = unit;
  if (skuCode) parsed.skuCode = skuCode;
  if (typeof rec.countFromCode === 'boolean') parsed.countFromCode = rec.countFromCode;
  if (typeof rec.qtyPerCode === 'number') parsed.qtyPerCode = rec.qtyPerCode;
  if (typeof rec.quantity === 'number') parsed.quantity = rec.quantity;
  if (typeof rec.fresh === 'boolean') parsed.fresh = rec.fresh;
  if (typeof rec.archived === 'boolean') parsed.archived = rec.archived;
  return parsed;
}

/** 码上带了件数，或一码不是 1 件时，折成基本单位。单独认货返回 null。 */
export function gs1BaseQuantity(parsed: {
  quantity?: number;
  qtyPerCode?: number;
  unit?: string;
  countFromCode?: boolean;
}): number | null {
  if (parsed.countFromCode !== true && (parsed.qtyPerCode ?? 1) === 1) return null;
  if (typeof parsed.quantity !== 'number' || !Number.isFinite(parsed.quantity) || parsed.quantity <= 0) return null;
  const raw = parsed.unit ? parsed.quantity * (parsed.qtyPerCode ?? 1) : parsed.quantity;
  return Math.round(raw * 1000) / 1000;
}

export async function lookupGs1(
  baseUrl: string,
  raw: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Gs1ScanParse> {
  const body = await postJson(fetchImpl, requestUrl(baseUrl, '/api/gs1/parse'), { barcode: raw });
  return asGs1(body);
}

/**
 * 模块开着时先解析。普通文本仍走条码再编码。
 * 解不开或新码只返回说明，不建档。模块关着或服务说已关闭时，按原来的文本查。
 */
export async function resolveSkuScan(
  baseUrl: string,
  raw: string,
  gs1On: boolean,
  fetchImpl: typeof fetch = fetch,
): Promise<ResolvedSkuScan> {
  const trimmed = raw.trim();
  if (!trimmed) return { hit: null, message: null, parsed: null };
  if (!gs1On) {
    return { hit: await lookupSku(baseUrl, trimmed, fetchImpl), message: null, parsed: null };
  }
  let parsed: Gs1ScanParse;
  try {
    parsed = await lookupGs1(baseUrl, trimmed, fetchImpl);
  } catch (err) {
    if (err instanceof FieldApiError && err.code === 'WMS_GS1_DISABLED') {
      return { hit: await lookupSku(baseUrl, trimmed, fetchImpl), message: null, parsed: null };
    }
    throw err;
  }
  if (parsed.kind === 'plain') {
    return { hit: await lookupSku(baseUrl, trimmed, fetchImpl), message: null, parsed };
  }
  if (parsed.kind === 'invalid') {
    return { hit: null, message: parsed.reason ?? '这个码解不开', parsed };
  }
  if (parsed.fresh) {
    return { hit: null, message: `新码 ${parsed.gtin ?? trimmed}，先在电脑上登记`, parsed };
  }
  if (!parsed.skuCode) {
    return { hit: null, message: '这串码没有商品码', parsed };
  }
  return { hit: await lookupSku(baseUrl, parsed.skuCode, fetchImpl), message: null, parsed };
}

/** 只认库位编码，不拿名称或模糊 q 去猜。 */
export async function lookupLocation(
  baseUrl: string,
  raw: string,
  fetchImpl: typeof fetch = fetch,
): Promise<FieldLocationHit | null> {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const body = await getJson(fetchImpl, requestUrl(baseUrl, `/api/locations?code=${encodeURIComponent(trimmed)}`));
  return asLocation(readExactRow(body));
}

/** 手持盘点只录实盘。关单留在电脑上，因为关单会改库存。 */

export interface CountLine {
  skuCode: string;
  name: string;
  locationCode: string;
  batchNo: string;
  unit: string | null;
  expectedQty: number;
  countedQty: number | null;
}

export interface CountCard {
  stocktakeNo: string;
  state: string;
  note: string | null;
  scope: string[] | '全场';
  lineCount: number;
  countedCount: number;
}

export interface CountSheet extends CountCard {
  lines: CountLine[];
}

export function openCounts(rows: readonly CountCard[]): CountCard[] {
  return rows.filter((row) => row.state === 'created');
}

export function nextUncounted(lines: readonly CountLine[]): CountLine | null {
  return lines.find((line) => line.countedQty === null) ?? null;
}

export function countBody(line: CountLine, countedQty: number): {
  skuCode: string;
  locationCode: string;
  batchNo: string;
  countedQty: number;
} {
  return {
    skuCode: line.skuCode,
    locationCode: line.locationCode,
    batchNo: line.batchNo,
    countedQty,
  };
}

export function parseCountQty(raw: string): { ok: true; qty: number } | { ok: false; message: string } {
  const text = raw.trim();
  if (!text) return { ok: false, message: '填实盘数量' };
  const qty = Number(text);
  if (!Number.isFinite(qty) || qty < 0) return { ok: false, message: '数量要大于或等于 0' };
  const rounded = Math.round(qty * 1000) / 1000;
  if (Math.abs(qty - rounded) > 1e-9) return { ok: false, message: '数量最多 3 位小数' };
  return { ok: true, qty: rounded };
}

export function readCountList(body: unknown): CountCard[] | null {
  if (!Array.isArray(body)) return null;
  const rows: CountCard[] = [];
  for (const item of body) {
    const card = readCard(item);
    if (!card) return null;
    rows.push(card);
  }
  return rows;
}

export function readCountSheet(body: unknown): CountSheet | null {
  const card = readCard(body);
  if (!card || !body || typeof body !== 'object') return null;
  const rec = body as { lines?: unknown };
  if (!Array.isArray(rec.lines)) return null;
  const lines: CountLine[] = [];
  for (const item of rec.lines) {
    const line = readLine(item);
    if (!line) return null;
    lines.push(line);
  }
  return { ...card, lines };
}

function readCard(body: unknown): CountCard | null {
  if (!body || typeof body !== 'object') return null;
  const rec = body as Record<string, unknown>;
  if (typeof rec.stocktakeNo !== 'string' || typeof rec.state !== 'string') return null;
  const scope = rec.scope === '全场' ? '全场' : Array.isArray(rec.scope) ? rec.scope.filter((item): item is string => typeof item === 'string') : null;
  if (!scope) return null;
  return {
    stocktakeNo: rec.stocktakeNo,
    state: rec.state,
    note: typeof rec.note === 'string' ? rec.note : null,
    scope,
    lineCount: typeof rec.lineCount === 'number' ? rec.lineCount : 0,
    countedCount: typeof rec.countedCount === 'number' ? rec.countedCount : 0,
  };
}

function readLine(value: unknown): CountLine | null {
  if (!value || typeof value !== 'object') return null;
  const rec = value as Record<string, unknown>;
  if (typeof rec.skuCode !== 'string' || typeof rec.locationCode !== 'string' || typeof rec.batchNo !== 'string') return null;
  if (typeof rec.expectedQty !== 'number') return null;
  const countedQty = rec.countedQty === null ? null : typeof rec.countedQty === 'number' ? rec.countedQty : undefined;
  if (countedQty === undefined) return null;
  return {
    skuCode: rec.skuCode,
    name: typeof rec.name === 'string' ? rec.name : '',
    locationCode: rec.locationCode,
    batchNo: rec.batchNo,
    unit: typeof rec.unit === 'string' ? rec.unit : null,
    expectedQty: rec.expectedQty,
    countedQty,
  };
}

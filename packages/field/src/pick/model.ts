/** 手持拣货只拣满建议库位和批次，不短拣、不拆桶。 */

const QTY_EPS = 0.0005;

export interface PickLine {
  orderNo: string;
  skuCode: string;
  skuName: string;
  unit: string | null;
  qtyToPick: number;
  pickedQty: number;
  suggestedLocationCode: string;
  suggestedBatchNo: string;
}

export interface PickDoc {
  pickingNo: string;
  state: string;
  note: string | null;
  lines: PickLine[];
}

export function lineDone(line: PickLine): boolean {
  return line.pickedQty + QTY_EPS >= line.qtyToPick;
}

export function remaining(lines: readonly PickLine[]): PickLine[] {
  return lines.filter((line) => !lineDone(line));
}

export function allDone(lines: readonly PickLine[]): boolean {
  return lines.length > 0 && remaining(lines).length === 0;
}

export function nextOpenLine(lines: readonly PickLine[]): PickLine | null {
  return remaining(lines)[0] ?? null;
}

/** 累计实拣写成应拣数量，库位和批次都用建议值。 */
export function pickBody(line: PickLine): {
  orderNo: string;
  skuCode: string;
  suggestedBatchNo: string;
  pickedQty: number;
  locationCode: string;
  pickedBatchNo: string;
} {
  return {
    orderNo: line.orderNo,
    skuCode: line.skuCode,
    suggestedBatchNo: line.suggestedBatchNo,
    pickedQty: line.qtyToPick,
    locationCode: line.suggestedLocationCode,
    pickedBatchNo: line.suggestedBatchNo,
  };
}

export function readPickList(body: unknown): PickDoc[] | null {
  if (!Array.isArray(body)) return null;
  const rows: PickDoc[] = [];
  for (const item of body) {
    const doc = readPick(item);
    if (!doc) return null;
    rows.push(doc);
  }
  return rows;
}

export function readPick(body: unknown): PickDoc | null {
  if (!body || typeof body !== 'object') return null;
  const rec = body as Record<string, unknown>;
  if (typeof rec.pickingNo !== 'string' || typeof rec.state !== 'string' || !Array.isArray(rec.lines)) return null;
  const lines: PickLine[] = [];
  for (const item of rec.lines) {
    const line = readLine(item);
    if (!line) return null;
    lines.push(line);
  }
  return {
    pickingNo: rec.pickingNo,
    state: rec.state,
    note: typeof rec.note === 'string' ? rec.note : null,
    lines,
  };
}

function readLine(value: unknown): PickLine | null {
  if (!value || typeof value !== 'object') return null;
  const rec = value as Record<string, unknown>;
  if (typeof rec.orderNo !== 'string' || typeof rec.skuCode !== 'string') return null;
  if (typeof rec.qtyToPick !== 'number' || typeof rec.pickedQty !== 'number') return null;
  if (typeof rec.suggestedLocationCode !== 'string' || typeof rec.suggestedBatchNo !== 'string') return null;
  return {
    orderNo: rec.orderNo,
    skuCode: rec.skuCode,
    skuName: typeof rec.skuName === 'string' ? rec.skuName : '',
    unit: typeof rec.unit === 'string' ? rec.unit : null,
    qtyToPick: rec.qtyToPick,
    pickedQty: rec.pickedQty,
    suggestedLocationCode: rec.suggestedLocationCode,
    suggestedBatchNo: rec.suggestedBatchNo,
  };
}

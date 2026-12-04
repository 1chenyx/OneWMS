/**
 * 打印版式。一张纸上的文字、条码、明细表、横线，位置和尺寸都是毫米。
 * 没存过的种类用内置版式，打出来和原来的固定纸样一致。
 * 坐标从纸的左上角算起，内置版式已经把内容放在页边距里面。
 * 打印时 @page 边距用 0（见 printPage），否则会在设计边距之外再缩一圈。
 * 明细比格子高时，格子以下的内容在画的时候下移，不改存着的坐标。
 */

export type PrintKind =
  | 'order.in'
  | 'order.asn'
  | 'order.return.in'
  | 'order.out'
  | 'order.return.out'
  | 'picking'
  | 'wave'
  | 'stocktake'
  | 'transfer'
  | 'scrap'
  | 'label.sku'
  | 'label.location'
  | 'label.lpn';

export type Align = 'left' | 'center' | 'right';

export interface FieldDef {
  id: string;
  label: string;
  scope: 'doc' | 'line';
  align?: Align;
  /** 这一列整表都空着时不印（单价、金额） */
  hideEmpty?: boolean;
}

export interface TextItem {
  id: string;
  type: 'text';
  x: number;
  y: number;
  w: number;
  h: number;
  /** `{字段}` 换成单据上的值。没有占位符就是固定文字 */
  text: string;
  fontSize: number;
  bold: boolean;
  align: Align;
  hideEmpty: boolean;
}

export interface BarcodeItem {
  id: string;
  type: 'barcode';
  x: number;
  y: number;
  w: number;
  h: number;
  field: string;
  symbology: 'code128' | 'qr';
  showValue: boolean;
}

export interface TableColumn {
  field: string;
  heading: string;
  align: Align;
  /** 0 = 自动，其余是百分比 */
  width: number;
  hideEmpty: boolean;
}

export interface TableItem {
  id: string;
  type: 'table';
  x: number;
  y: number;
  w: number;
  h: number;
  fontSize: number;
  columns: TableColumn[];
  /** 空 = 保持原顺序 */
  sortField: string;
  /** 空 = 不印合计 */
  totalField: string;
  totalLabel: string;
}

export interface LineItem {
  id: string;
  type: 'line';
  x: number;
  y: number;
  w: number;
  h: number;
}

export type DesignItem = TextItem | BarcodeItem | TableItem | LineItem;

export interface PaperSize {
  widthMm: number;
  heightMm: number;
  marginMm: number;
}

export interface PrintTemplate {
  kind: PrintKind;
  paper: PaperSize;
  /** 标签每行几张。单据不用 */
  columns: number;
  items: DesignItem[];
}

export interface PrintDoc {
  fields: Record<string, string>;
  lines: Record<string, string>[];
  totals: Record<string, string>;
}

export interface PlacedItem {
  item: DesignItem;
  y: number;
  h: number;
}

export const PRINT_KINDS: readonly PrintKind[] = [
  'order.in',
  'order.asn',
  'order.return.in',
  'order.out',
  'order.return.out',
  'picking',
  'wave',
  'stocktake',
  'transfer',
  'scrap',
  'label.sku',
  'label.location',
  'label.lpn',
];

export const KIND_LABEL: Record<PrintKind, string> = {
  'order.in': '入库单',
  'order.asn': '到货预报',
  'order.return.in': '客退单',
  'order.out': '出库单',
  'order.return.out': '退供单',
  picking: '拣货单',
  wave: '波次',
  stocktake: '盘点单',
  transfer: '调拨单',
  scrap: '报损单',
  'label.sku': '商品标签',
  'label.location': '库位标签',
  'label.lpn': '托盘标签',
};

/** 这张出入库单用哪一套版式。退货优先；预报只在还停在已预报时。 */
export function orderPrintKind(order: {
  direction: 'in' | 'out';
  state: string;
  returnOfOrderNo?: string | null;
}): PrintKind {
  if (order.returnOfOrderNo) return order.direction === 'in' ? 'order.return.in' : 'order.return.out';
  if (order.direction === 'in' && order.state === 'announced') return 'order.asn';
  return order.direction === 'in' ? 'order.in' : 'order.out';
}

export const PAPER_PRESETS: readonly { key: string; label: string; widthMm: number; heightMm: number }[] = [
  { key: 'a4', label: 'A4（210 × 297 mm）', widthMm: 210, heightMm: 297 },
  { key: 'a5', label: 'A5（148 × 210 mm）', widthMm: 148, heightMm: 210 },
  { key: '40x25', label: '40 × 25 mm', widthMm: 40, heightMm: 25 },
  { key: '60x35', label: '60 × 35 mm', widthMm: 60, heightMm: 35 },
  { key: '80x45', label: '80 × 45 mm', widthMm: 80, heightMm: 45 },
];

const A4: PaperSize = { widthMm: 210, heightMm: 297, marginMm: 12 };
const LABEL_PAPER: PaperSize = { widthMm: 60, heightMm: 35, marginMm: 1 };

const ORDER_DOC: FieldDef[] = [
  { id: 'title', label: '标题', scope: 'doc' },
  { id: 'orderNo', label: '单号', scope: 'doc' },
  { id: 'createdAt', label: '创建时间', scope: 'doc' },
  { id: 'state', label: '状态', scope: 'doc' },
  { id: 'partnerName', label: '往来单位', scope: 'doc' },
  { id: 'partnerCode', label: '往来单位编码', scope: 'doc' },
  { id: 'returnOfOrderNo', label: '原单号', scope: 'doc' },
  { id: 'expectedAt', label: '预计到货', scope: 'doc' },
  { id: 'note', label: '备注', scope: 'doc' },
];

const ORDER_LINE: FieldDef[] = [
  { id: 'skuCode', label: 'SKU', scope: 'line' },
  { id: 'name', label: '名称', scope: 'line' },
  { id: 'quantity', label: '数量', scope: 'line', align: 'right' },
  { id: 'unitPrice', label: '单价', scope: 'line', align: 'right', hideEmpty: true },
  { id: 'amount', label: '金额', scope: 'line', align: 'right', hideEmpty: true },
  { id: 'batchNo', label: '批次', scope: 'line' },
  { id: 'batchExpiryDate', label: '效期', scope: 'line' },
  { id: 'locationCode', label: '库位', scope: 'line' },
  { id: 'serials', label: '序列号', scope: 'line' },
];

const PICK_DOC: FieldDef[] = [
  { id: 'title', label: '标题', scope: 'doc' },
  { id: 'pickingNo', label: '拣货单号', scope: 'doc' },
  { id: 'orderNos', label: '关联出库单', scope: 'doc' },
  { id: 'createdAt', label: '创建时间', scope: 'doc' },
  { id: 'state', label: '状态', scope: 'doc' },
  { id: 'note', label: '备注', scope: 'doc' },
];

const PICK_LINE: FieldDef[] = [
  { id: 'mark', label: '勾选框', scope: 'line' },
  { id: 'skuCode', label: 'SKU', scope: 'line' },
  { id: 'skuName', label: '名称', scope: 'line' },
  { id: 'suggestedLocationCode', label: '建议库位', scope: 'line' },
  { id: 'suggestedBatchNo', label: '建议批次', scope: 'line' },
  { id: 'qtyToPick', label: '应拣', scope: 'line', align: 'right' },
  { id: 'pickedQty', label: '已拣', scope: 'line', align: 'right' },
  { id: 'orderNo', label: '出库单号', scope: 'line' },
];

const WAVE_DOC: FieldDef[] = [
  { id: 'title', label: '标题', scope: 'doc' },
  { id: 'waveNo', label: '波次号', scope: 'doc' },
  { id: 'orderNos', label: '出库单', scope: 'doc' },
  { id: 'pickingNo', label: '拣货单号', scope: 'doc' },
  { id: 'createdAt', label: '创建时间', scope: 'doc' },
  { id: 'state', label: '状态', scope: 'doc' },
  { id: 'note', label: '备注', scope: 'doc' },
];

const WAVE_LINE: FieldDef[] = [
  { id: 'locationCode', label: '库位', scope: 'line' },
  { id: 'skuCode', label: 'SKU', scope: 'line' },
  { id: 'skuName', label: '名称', scope: 'line' },
  { id: 'batchNo', label: '批次', scope: 'line' },
  { id: 'quantity', label: '数量', scope: 'line', align: 'right' },
  { id: 'orderDetail', label: '来源', scope: 'line' },
];

const STOCKTAKE_DOC: FieldDef[] = [
  { id: 'title', label: '标题', scope: 'doc' },
  { id: 'stocktakeNo', label: '盘点单号', scope: 'doc' },
  { id: 'createdAt', label: '创建时间', scope: 'doc' },
  { id: 'state', label: '状态', scope: 'doc' },
  { id: 'scope', label: '范围', scope: 'doc' },
  { id: 'progress', label: '进度', scope: 'doc' },
  { id: 'note', label: '备注', scope: 'doc' },
];

const STOCKTAKE_LINE: FieldDef[] = [
  { id: 'skuCode', label: 'SKU', scope: 'line' },
  { id: 'name', label: '名称', scope: 'line' },
  { id: 'locationCode', label: '库位', scope: 'line' },
  { id: 'batchNo', label: '批次', scope: 'line' },
  { id: 'expectedQty', label: '账面', scope: 'line', align: 'right' },
  { id: 'countedQty', label: '实盘', scope: 'line', align: 'right' },
  { id: 'delta', label: '差异', scope: 'line', align: 'right' },
];

const TRANSFER_DOC: FieldDef[] = [
  { id: 'title', label: '标题', scope: 'doc' },
  { id: 'transferNo', label: '调拨单号', scope: 'doc' },
  { id: 'createdAt', label: '创建时间', scope: 'doc' },
  { id: 'state', label: '状态', scope: 'doc' },
  { id: 'fromWarehouse', label: '调出仓库', scope: 'doc' },
  { id: 'toWarehouse', label: '调入仓库', scope: 'doc' },
  { id: 'note', label: '备注', scope: 'doc' },
];

const TRANSFER_LINE: FieldDef[] = [
  { id: 'skuCode', label: 'SKU', scope: 'line' },
  { id: 'name', label: '名称', scope: 'line' },
  { id: 'fromLocationCode', label: '源库位', scope: 'line' },
  { id: 'toLocationCode', label: '目标库位', scope: 'line' },
  { id: 'batchNo', label: '批次', scope: 'line' },
  { id: 'quantity', label: '数量', scope: 'line', align: 'right' },
];

const SCRAP_DOC: FieldDef[] = [
  { id: 'title', label: '标题', scope: 'doc' },
  { id: 'scrapNo', label: '报损单号', scope: 'doc' },
  { id: 'createdAt', label: '创建时间', scope: 'doc' },
  { id: 'state', label: '状态', scope: 'doc' },
  { id: 'note', label: '备注', scope: 'doc' },
];

const SCRAP_LINE: FieldDef[] = [
  { id: 'skuCode', label: 'SKU', scope: 'line' },
  { id: 'name', label: '名称', scope: 'line' },
  { id: 'locationCode', label: '库位', scope: 'line' },
  { id: 'batchNo', label: '批次', scope: 'line' },
  { id: 'quantity', label: '数量', scope: 'line', align: 'right' },
];

const LABEL_FIELDS: Record<'label.sku' | 'label.location' | 'label.lpn', FieldDef[]> = {
  'label.sku': [
    { id: 'value', label: '码值', scope: 'doc' },
    { id: 'code', label: 'SKU 编码', scope: 'doc' },
    { id: 'title', label: '商品名称', scope: 'doc' },
    { id: 'unit', label: '单位', scope: 'doc', hideEmpty: true },
  ],
  'label.location': [
    { id: 'value', label: '码值', scope: 'doc' },
    { id: 'code', label: '库位编码', scope: 'doc' },
    { id: 'title', label: '库位名称', scope: 'doc' },
    { id: 'warehouse', label: '仓库', scope: 'doc', hideEmpty: true },
  ],
  'label.lpn': [
    { id: 'value', label: '码值', scope: 'doc' },
    { id: 'code', label: '托盘号', scope: 'doc' },
    { id: 'title', label: '所在库位', scope: 'doc' },
    { id: 'lineCount', label: '行数', scope: 'doc' },
  ],
};

export function isPrintKind(value: string): value is PrintKind {
  return (PRINT_KINDS as readonly string[]).includes(value);
}

export function isLabelKind(kind: PrintKind): boolean {
  return kind.startsWith('label.');
}

export function fieldsOf(kind: PrintKind): { doc: FieldDef[]; line: FieldDef[] } {
  if (kind === 'order.in' || kind === 'order.out' || kind === 'order.asn' || kind === 'order.return.in' || kind === 'order.return.out') {
    return { doc: ORDER_DOC, line: ORDER_LINE };
  }
  if (kind === 'picking') return { doc: PICK_DOC, line: PICK_LINE };
  if (kind === 'wave') return { doc: WAVE_DOC, line: WAVE_LINE };
  if (kind === 'stocktake') return { doc: STOCKTAKE_DOC, line: STOCKTAKE_LINE };
  if (kind === 'transfer') return { doc: TRANSFER_DOC, line: TRANSFER_LINE };
  if (kind === 'scrap') return { doc: SCRAP_DOC, line: SCRAP_LINE };
  return { doc: LABEL_FIELDS[kind], line: [] };
}

export function fieldById(kind: PrintKind, id: string): FieldDef | undefined {
  const fields = fieldsOf(kind);
  return fields.doc.find((field) => field.id === id) ?? fields.line.find((field) => field.id === id);
}

export function formatPrintTime(iso: string): string {
  if (!iso) return '';
  return iso.slice(0, 19).replace('T', ' ');
}

export function preferredBarcodeField(kind: PrintKind): string {
  if (kind === 'picking') return 'pickingNo';
  if (kind === 'wave') return 'waveNo';
  if (kind === 'stocktake') return 'stocktakeNo';
  if (kind === 'transfer') return 'transferNo';
  if (kind === 'scrap') return 'scrapNo';
  if (isLabelKind(kind)) return 'value';
  return 'orderNo';
}

let itemSeq = 0;

export function newItemId(): string {
  itemSeq += 1;
  return `b${Date.now().toString(36)}${itemSeq}`;
}

function num(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n * 100) / 100));
}

function alignOf(value: unknown, fallback: Align): Align {
  return value === 'center' || value === 'right' || value === 'left' ? value : fallback;
}

function textAt(
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  text: string,
  extra: Partial<Pick<TextItem, 'fontSize' | 'bold' | 'align' | 'hideEmpty'>> = {},
): TextItem {
  return {
    id,
    type: 'text',
    x,
    y,
    w,
    h,
    text,
    fontSize: extra.fontSize ?? 12,
    bold: extra.bold ?? false,
    align: extra.align ?? 'left',
    hideEmpty: extra.hideEmpty ?? true,
  };
}

function col(field: string, heading: string, align: Align = 'left', hideEmpty = false): TableColumn {
  return { field, heading, align, width: 0, hideEmpty };
}

function tableAt(
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  columns: TableColumn[],
  extra: Partial<Pick<TableItem, 'fontSize' | 'sortField' | 'totalField' | 'totalLabel'>> = {},
): TableItem {
  return {
    id,
    type: 'table',
    x,
    y,
    w,
    h,
    fontSize: extra.fontSize ?? 12,
    columns,
    sortField: extra.sortField ?? '',
    totalField: extra.totalField ?? '',
    totalLabel: extra.totalLabel ?? '',
  };
}

function barcodeAt(id: string, x: number, y: number, w: number, h: number, field: string): BarcodeItem {
  return { id, type: 'barcode', x, y, w, h, field, symbology: 'code128', showValue: true };
}

function orderItems(prefix: string, locationHeading: string, withExpiry: boolean, sign = '签收人签字'): DesignItem[] {
  const columns = [
    col('skuCode', 'SKU'),
    col('name', '名称'),
    col('quantity', '数量', 'right'),
    col('unitPrice', '单价', 'right', true),
    col('amount', '金额', 'right', true),
    col('batchNo', '批次'),
    ...(withExpiry ? [col('batchExpiryDate', '效期')] : []),
    col('locationCode', locationHeading),
  ];
  const items: DesignItem[] = [
    textAt(`${prefix}-title`, 12, 12, 186, 10, '{title}', { fontSize: 18, bold: true, align: 'center', hideEmpty: false }),
    textAt(`${prefix}-created`, 12, 24, 186, 7, '创建时间：{createdAt}', { hideEmpty: false }),
    textAt(`${prefix}-return`, 12, 33, 90, 7, '原单号：{returnOfOrderNo}'),
  ];
  if (withExpiry) {
    items.push(
      textAt(`${prefix}-expected`, 108, 33, 90, 7, '预计到货：{expectedAt}'),
      textAt(`${prefix}-partner`, 12, 42, 90, 7, '往来单位：{partnerName}', { hideEmpty: false }),
      textAt(`${prefix}-note`, 108, 42, 90, 7, '备注：{note}'),
    );
  } else {
    items.push(
      textAt(`${prefix}-partner`, 108, 33, 90, 7, '往来单位：{partnerName}', { hideEmpty: false }),
      textAt(`${prefix}-note`, 12, 42, 186, 7, '备注：{note}'),
    );
  }
  items.push(
    tableAt(`${prefix}-table`, 12, 52, 186, 96, columns, { totalField: 'amount', totalLabel: '金额合计' }),
    textAt(`${prefix}-sign`, 12, 154, 186, 8, `${sign}：______________　　日期：______________`, { hideEmpty: false }),
  );
  return items;
}

function labelItems(prefix: string): DesignItem[] {
  return [
    barcodeAt(`${prefix}-barcode`, 1, 1, 58, 18, 'value'),
    textAt(`${prefix}-code`, 1, 20, 58, 5, '{code}', { fontSize: 9, align: 'center', hideEmpty: false }),
    textAt(`${prefix}-title`, 1, 26, 58, 7, '{title}', { fontSize: 9, align: 'center', hideEmpty: false }),
  ];
}

const DEFAULTS: Record<PrintKind, PrintTemplate> = {
  'order.in': { kind: 'order.in', paper: A4, columns: 1, items: orderItems('in', '目标库位', true) },
  'order.asn': { kind: 'order.asn', paper: A4, columns: 1, items: orderItems('asn', '目标库位', true, '收货人签字') },
  'order.return.in': { kind: 'order.return.in', paper: A4, columns: 1, items: orderItems('rtin', '目标库位', true) },
  'order.out': { kind: 'order.out', paper: A4, columns: 1, items: orderItems('out', '库位', false) },
  'order.return.out': { kind: 'order.return.out', paper: A4, columns: 1, items: orderItems('rtout', '库位', false, '经办人签字') },
  picking: {
    kind: 'picking',
    paper: A4,
    columns: 1,
    items: [
      textAt('pk-title', 12, 12, 186, 10, '{title}', { fontSize: 18, bold: true, align: 'center', hideEmpty: false }),
      textAt('pk-orders', 12, 24, 186, 7, '关联出库单：{orderNos}', { hideEmpty: false }),
      textAt('pk-created', 12, 33, 90, 7, '创建时间：{createdAt}', { hideEmpty: false }),
      textAt('pk-state', 108, 33, 90, 7, '状态：{state}', { hideEmpty: false }),
      textAt('pk-note', 12, 42, 186, 7, '备注：{note}'),
      tableAt(
        'pk-table',
        12,
        52,
        186,
        90,
        [
          col('mark', '拣'),
          col('skuCode', 'SKU'),
          col('skuName', '名称'),
          col('suggestedLocationCode', '建议库位'),
          col('suggestedBatchNo', '建议批次'),
          col('qtyToPick', '应拣', 'right'),
          col('pickedQty', '已拣', 'right'),
        ],
        { sortField: 'suggestedLocationCode' },
      ),
      textAt('pk-sign', 12, 148, 186, 8, '拣货人签字：______________　　日期：______________', { hideEmpty: false }),
    ],
  },
  wave: {
    kind: 'wave',
    paper: A4,
    columns: 1,
    items: [
      textAt('wv-title', 12, 12, 186, 10, '{title}', { fontSize: 18, bold: true, align: 'center', hideEmpty: false }),
      textAt('wv-orders', 12, 24, 186, 7, '出库单：{orderNos}', { hideEmpty: false }),
      textAt('wv-created', 12, 33, 90, 7, '创建时间：{createdAt}', { hideEmpty: false }),
      textAt('wv-state', 108, 33, 90, 7, '状态：{state}', { hideEmpty: false }),
      textAt('wv-picking', 12, 42, 90, 7, '拣货单：{pickingNo}'),
      textAt('wv-note', 108, 42, 90, 7, '备注：{note}'),
      tableAt(
        'wv-table',
        12,
        52,
        186,
        90,
        [
          col('locationCode', '库位'),
          col('skuCode', 'SKU'),
          col('skuName', '名称'),
          col('batchNo', '批次'),
          col('quantity', '数量', 'right'),
          col('orderDetail', '来源'),
        ],
        { sortField: 'locationCode' },
      ),
      textAt('wv-sign', 12, 148, 186, 8, '拣货人签字：______________　　日期：______________', { hideEmpty: false }),
    ],
  },
  stocktake: {
    kind: 'stocktake',
    paper: A4,
    columns: 1,
    items: [
      textAt('st-title', 12, 12, 186, 10, '{title}', { fontSize: 18, bold: true, align: 'center', hideEmpty: false }),
      textAt('st-scope', 12, 24, 186, 7, '范围：{scope}', { hideEmpty: false }),
      textAt('st-created', 12, 33, 90, 7, '创建时间：{createdAt}', { hideEmpty: false }),
      textAt('st-state', 108, 33, 90, 7, '状态：{state}', { hideEmpty: false }),
      textAt('st-progress', 12, 42, 90, 7, '进度：{progress}', { hideEmpty: false }),
      textAt('st-note', 108, 42, 90, 7, '备注：{note}'),
      tableAt(
        'st-table',
        12,
        52,
        186,
        96,
        [
          col('skuCode', 'SKU'),
          col('name', '名称'),
          col('locationCode', '库位'),
          col('batchNo', '批次'),
          col('expectedQty', '账面', 'right'),
          col('countedQty', '实盘', 'right'),
          col('delta', '差异', 'right'),
        ],
        { sortField: 'locationCode' },
      ),
      textAt('st-sign', 12, 154, 186, 8, '盘点人签字：______________　　日期：______________', { hideEmpty: false }),
    ],
  },
  transfer: {
    kind: 'transfer',
    paper: A4,
    columns: 1,
    items: [
      textAt('tr-title', 12, 12, 186, 10, '{title}', { fontSize: 18, bold: true, align: 'center', hideEmpty: false }),
      textAt('tr-from', 12, 24, 90, 7, '调出：{fromWarehouse}', { hideEmpty: false }),
      textAt('tr-to', 108, 24, 90, 7, '调入：{toWarehouse}', { hideEmpty: false }),
      textAt('tr-created', 12, 33, 90, 7, '创建时间：{createdAt}', { hideEmpty: false }),
      textAt('tr-state', 108, 33, 90, 7, '状态：{state}', { hideEmpty: false }),
      textAt('tr-note', 12, 42, 186, 7, '备注：{note}'),
      tableAt('tr-table', 12, 52, 186, 96, [
        col('skuCode', 'SKU'),
        col('name', '名称'),
        col('fromLocationCode', '源库位'),
        col('toLocationCode', '目标库位'),
        col('batchNo', '批次'),
        col('quantity', '数量', 'right'),
      ]),
      textAt('tr-sign', 12, 154, 186, 8, '发货人签字：______________　　收货人签字：______________', { hideEmpty: false }),
    ],
  },
  scrap: {
    kind: 'scrap',
    paper: A4,
    columns: 1,
    items: [
      textAt('sc-title', 12, 12, 186, 10, '{title}', { fontSize: 18, bold: true, align: 'center', hideEmpty: false }),
      textAt('sc-created', 12, 24, 90, 7, '创建时间：{createdAt}', { hideEmpty: false }),
      textAt('sc-state', 108, 24, 90, 7, '状态：{state}', { hideEmpty: false }),
      textAt('sc-note', 12, 33, 186, 7, '备注：{note}'),
      tableAt('sc-table', 12, 44, 186, 104, [
        col('skuCode', 'SKU'),
        col('name', '名称'),
        col('locationCode', '库位'),
        col('batchNo', '批次'),
        col('quantity', '数量', 'right'),
      ]),
      textAt('sc-sign', 12, 154, 186, 8, '确认人签字：______________　　日期：______________', { hideEmpty: false }),
    ],
  },
  'label.sku': { kind: 'label.sku', paper: LABEL_PAPER, columns: 3, items: labelItems('sku') },
  'label.location': { kind: 'label.location', paper: LABEL_PAPER, columns: 3, items: labelItems('loc') },
  'label.lpn': { kind: 'label.lpn', paper: LABEL_PAPER, columns: 3, items: labelItems('lpn') },
};

export function defaultTemplate(kind: PrintKind): PrintTemplate {
  return structuredClone(DEFAULTS[kind]);
}

/** 设计坐标已经含页边距。交给浏览器的页边距必须是 0。 */
export function printPage(template: PrintTemplate): PaperSize {
  return { widthMm: template.paper.widthMm, heightMm: template.paper.heightMm, marginMm: 0 };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function parseColumn(kind: PrintKind, raw: unknown): TableColumn | null {
  const source = asRecord(raw);
  if (!source || typeof source.field !== 'string' || !fieldById(kind, source.field)) return null;
  const known = fieldById(kind, source.field)!;
  return {
    field: source.field,
    heading: typeof source.heading === 'string' && source.heading.trim() ? source.heading.trim().slice(0, 40) : known.label,
    align: alignOf(source.align, known.align ?? 'left'),
    width: num(source.width, 0, 0, 80),
    hideEmpty: typeof source.hideEmpty === 'boolean' ? source.hideEmpty : (known.hideEmpty ?? false),
  };
}

function parseTextItem(raw: Record<string, unknown>, index: number): TextItem | null {
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 40) : `text-${index}`;
  const text = typeof raw.text === 'string' ? raw.text.slice(0, 200) : '';
  return textAt(
    id,
    num(raw.x, 0, -20, 500),
    num(raw.y, 0, -20, 500),
    num(raw.w, 40, 4, 500),
    num(raw.h, 7, 3, 200),
    text,
    {
      fontSize: num(raw.fontSize, 12, 6, 72),
      bold: raw.bold === true,
      align: alignOf(raw.align, 'left'),
      hideEmpty: raw.hideEmpty === true,
    },
  );
}

function parseItem(kind: PrintKind, raw: unknown, index: number): DesignItem | null {
  const source = asRecord(raw);
  if (!source) return null;
  const id = typeof source.id === 'string' && source.id.trim() ? source.id.trim().slice(0, 40) : `item-${index}`;
  if (source.type === 'line') {
    return {
      id,
      type: 'line',
      x: num(source.x, 0, -20, 500),
      y: num(source.y, 0, -20, 500),
      w: num(source.w, 40, 4, 500),
      h: num(source.h, 4, 0.2, 40),
    };
  }
  if (source.type === 'text') return parseTextItem({ ...source, id }, index);
  if (source.type === 'barcode') {
    const field = typeof source.field === 'string' ? source.field : '';
    if (!fieldById(kind, field) || fieldById(kind, field)?.scope !== 'doc') return null;
    return {
      id,
      type: 'barcode',
      x: num(source.x, 0, -20, 500),
      y: num(source.y, 0, -20, 500),
      w: num(source.w, 40, 8, 500),
      h: num(source.h, 16, 8, 200),
      field,
      symbology: source.symbology === 'qr' ? 'qr' : 'code128',
      showValue: source.showValue !== false,
    };
  }
  if (source.type === 'table') {
    const columns = Array.isArray(source.columns)
      ? source.columns.map((item) => parseColumn(kind, item)).filter((item): item is TableColumn => item !== null)
      : [];
    const sortField = typeof source.sortField === 'string' && fieldById(kind, source.sortField)?.scope === 'line' ? source.sortField : '';
    const totalField = typeof source.totalField === 'string' && fieldById(kind, source.totalField)?.scope === 'line' ? source.totalField : '';
    return {
      id,
      type: 'table',
      x: num(source.x, 0, -20, 500),
      y: num(source.y, 0, -20, 500),
      w: num(source.w, 80, 10, 500),
      h: num(source.h, 40, 8, 500),
      fontSize: num(source.fontSize, 12, 6, 36),
      columns,
      sortField,
      totalField,
      totalLabel: typeof source.totalLabel === 'string' ? source.totalLabel.slice(0, 40) : '',
    };
  }
  return null;
}

/** 上一版按块从上往下排。读到旧数据时铺成坐标，避免已保存的列设置丢掉。 */
function itemsFromBlocks(kind: PrintKind, paper: PaperSize, blocks: unknown[]): DesignItem[] {
  const items: DesignItem[] = [];
  let y = paper.marginMm;
  const x0 = paper.marginMm;
  const full = Math.max(10, paper.widthMm - paper.marginMm * 2);
  let half: { y: number; h: number } | null = null;
  blocks.forEach((raw, index) => {
    const source = asRecord(raw);
    if (!source || typeof source.type !== 'string') return;
    if (source.type === 'spacer') {
      y += num(source.heightMm, 8, 1, 80);
      half = null;
      return;
    }
    if (source.type === 'text') {
      const field = typeof source.field === 'string' ? source.field : '';
      if (field && !fieldById(kind, field)) return;
      const span = source.span === 12 ? 12 : 24;
      const label = typeof source.label === 'string' ? source.label : '';
      const showLabel = field ? source.showLabel !== false : false;
      const text = !field
        ? (typeof source.text === 'string' ? source.text : '')
        : showLabel
          ? `${label || fieldById(kind, field)?.label || field}：{${field}}`
          : `{${field}}`;
      const h = Math.max(6, num(source.fontSize, 12, 6, 72) * 0.55);
      const w = span === 12 ? full / 2 - 1 : full;
      let x = x0;
      let at = y;
      if (span === 12 && half) {
        x = x0 + full / 2 + 1;
        at = half.y;
        half = null;
      } else if (span === 12) {
        if (half) y = half.y + half.h + 1;
        at = y;
        half = { y, h };
      } else {
        if (half) y = half.y + half.h + 1;
        at = y;
        half = null;
      }
      const item = parseTextItem(
        {
          id: source.id,
          x,
          y: at,
          w,
          h,
          text,
          fontSize: source.fontSize,
          bold: source.bold,
          align: source.align,
          hideEmpty: source.hideEmpty,
        },
        index,
      );
      if (item) items.push(item);
      if (!(span === 12 && half)) y = Math.max(y, at + h + 1);
      return;
    }
    half = null;
    if (source.type === 'barcode' || source.type === 'table') {
      const h = source.type === 'barcode' ? num(source.heightMm, 16, 8, 80) : 40;
      const item = parseItem(kind, { ...source, x: x0, y, w: full, h }, index);
      if (item) items.push(item);
      y += h + 2;
    }
  });
  return items;
}

function parsePaper(raw: unknown, fallback: PaperSize): PaperSize {
  const source = asRecord(raw);
  return {
    widthMm: num(source?.widthMm, fallback.widthMm, 10, 500),
    heightMm: num(source?.heightMm, fallback.heightMm, 10, 500),
    marginMm: num(source?.marginMm, fallback.marginMm, 0, 40),
  };
}

/** 不是对象就当没存过。格子写错的丢掉，其余留下。 */
export function parseTemplate(kind: PrintKind, raw: unknown): PrintTemplate | null {
  const source = asRecord(raw);
  if (!source) return null;
  const fallback = DEFAULTS[kind];
  const paper = parsePaper(source.paper, fallback.paper);
  const columns = num(source.columns, fallback.columns, 1, 6);
  let items: DesignItem[];
  if (Array.isArray(source.items)) {
    items = source.items.map((item, index) => parseItem(kind, item, index)).filter((item): item is DesignItem => item !== null);
  } else if (Array.isArray(source.blocks)) {
    items = itemsFromBlocks(kind, paper, source.blocks);
  } else {
    items = structuredClone(fallback.items);
  }
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) item.id = `${item.id}-${seen.size}`;
    seen.add(item.id);
  }
  return { kind, paper, columns, items };
}

export function readTemplate(settings: unknown, kind: PrintKind): PrintTemplate {
  const record = asRecord(settings);
  const stored = asRecord(record?.printTemplates);
  return parseTemplate(kind, stored?.[kind]) ?? defaultTemplate(kind);
}

export function readTemplates(settings: unknown): Record<PrintKind, PrintTemplate> {
  const out = {} as Record<PrintKind, PrintTemplate>;
  for (const kind of PRINT_KINDS) out[kind] = readTemplate(settings, kind);
  return out;
}

export function sameTemplate(a: PrintTemplate, b: PrintTemplate): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** 和内置版式一样的种类不写入。空对象 = 全部用内置。 */
export function templatesToStore(shown: Record<PrintKind, PrintTemplate>): Record<string, PrintTemplate> {
  const out: Record<string, PrintTemplate> = {};
  for (const kind of PRINT_KINDS) {
    if (!sameTemplate(shown[kind], defaultTemplate(kind))) out[kind] = shown[kind];
  }
  return out;
}

export function templateChangeText(before: PrintTemplate, after: PrintTemplate): string {
  const bits: string[] = [];
  if (before.paper.widthMm !== after.paper.widthMm || before.paper.heightMm !== after.paper.heightMm) {
    bits.push(`纸张改为 ${after.paper.widthMm} × ${after.paper.heightMm} mm`);
  }
  if (before.paper.marginMm !== after.paper.marginMm) bits.push(`边距改为 ${after.paper.marginMm} mm`);
  if (before.columns !== after.columns) bits.push(`每行改为 ${after.columns} 张`);
  if (JSON.stringify(before.items) !== JSON.stringify(after.items)) bits.push('字段和排版改了');
  return bits.join('，') || '版式改了';
}

export function paperPresetKey(paper: PaperSize): string {
  const found = PAPER_PRESETS.find((preset) => preset.widthMm === paper.widthMm && preset.heightMm === paper.heightMm);
  return found?.key ?? 'custom';
}

export function renderPattern(text: string, fields: Record<string, string>): string {
  return text.replace(/\{([A-Za-z0-9_]+)\}/g, (_, id: string) => fields[id] ?? '');
}

/** 有占位符且每个值都空。固定文字算有内容。 */
export function patternIsEmpty(text: string, fields: Record<string, string>): boolean {
  const ids = [...text.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map((match) => match[1] ?? '');
  if (ids.length === 0) return false;
  return ids.every((id) => (fields[id] ?? '').trim() === '');
}

export function singleField(text: string): string | null {
  const match = text.match(/^(?:.*：)?\{([A-Za-z0-9_]+)\}$/);
  return match?.[1] ?? null;
}

export function sortLines(item: TableItem, lines: Record<string, string>[]): Record<string, string>[] {
  if (!item.sortField) return lines;
  const field = item.sortField;
  return [...lines].sort((a, b) => (a[field] ?? '').localeCompare(b[field] ?? ''));
}

export function visibleColumns(item: TableItem, lines: Record<string, string>[]): TableColumn[] {
  return item.columns.filter((column) => {
    if (!column.hideEmpty) return true;
    return lines.some((line) => (line[column.field] ?? '').trim() !== '');
  });
}

function tableNaturalHeight(item: TableItem, doc: PrintDoc): number {
  const lines = sortLines(item, doc.lines);
  const columns = visibleColumns(item, lines);
  const total = item.totalField ? (doc.totals[item.totalField] ?? '') : '';
  if (columns.length === 0 && !total) return item.h;
  const row = Math.max(6, item.fontSize * 0.6);
  const head = columns.length > 0 ? row + 1 : 0;
  const body = Math.max(lines.length, 1) * row;
  return head + body + (total ? row : 0);
}

/** 表格长过格子时，格子以下的元素跟着下移。x 和存着的 y 不动。 */
export function placeItems(template: PrintTemplate, doc: PrintDoc): PlacedItem[] {
  const sorted = [...template.items].sort((a, b) => a.y - b.y || a.x - b.x);
  let shift = 0;
  const placed = new Map<string, PlacedItem>();
  for (const item of sorted) {
    let h = item.h;
    const y = item.y + shift;
    if (item.type === 'table') {
      const natural = tableNaturalHeight(item, doc);
      if (natural > h) {
        shift += natural - h;
        h = natural;
      }
    }
    placed.set(item.id, { item, y, h });
  }
  return template.items.map((item) => placed.get(item.id)!);
}

export function contentBox(template: PrintTemplate): { x: number; y: number; w: number; h: number } {
  const m = template.paper.marginMm;
  return {
    x: m,
    y: m,
    w: Math.max(8, template.paper.widthMm - m * 2),
    h: Math.max(8, template.paper.heightMm - m * 2),
  };
}

function nextSpot(template: PrintTemplate): { x: number; y: number; w: number } {
  const box = contentBox(template);
  const bottom = template.items.reduce((max, item) => Math.max(max, item.y + item.h), box.y);
  return { x: box.x, y: Math.min(bottom + 2, Math.max(box.y, template.paper.heightMm - 10)), w: box.w };
}

/** 没给落点就接在现有内容下面。给了落点就用那个毫米坐标，宽度仍按内容区算。 */
function spotOf(template: PrintTemplate, at?: { x: number; y: number }): { x: number; y: number; w: number } {
  const spot = nextSpot(template);
  if (!at) return spot;
  return { x: num(at.x, spot.x, -20, 500), y: num(at.y, spot.y, -20, 500), w: spot.w };
}

/** 从落点往右，别超出右边距。 */
function fitWidth(template: PrintTemplate, x: number, want: number): number {
  const room = template.paper.widthMm - template.paper.marginMm - x;
  return num(Math.min(want, Math.max(room, 4)), want, 4, 500);
}

function withItems(template: PrintTemplate, items: DesignItem[]): PrintTemplate {
  return { ...template, items };
}

export function nextUnusedDocField(kind: PrintKind, template: PrintTemplate): string | null {
  const used = new Set<string>();
  for (const item of template.items) {
    if (item.type === 'text') {
      for (const match of item.text.matchAll(/\{([A-Za-z0-9_]+)\}/g)) {
        if (match[1]) used.add(match[1]);
      }
    } else if (item.type === 'barcode') used.add(item.field);
  }
  return fieldsOf(kind).doc.find((field) => !used.has(field.id))?.id ?? null;
}

export function addDocField(template: PrintTemplate, fieldId: string, at?: { x: number; y: number }): PrintTemplate {
  const field = fieldById(template.kind, fieldId);
  if (!field || field.scope !== 'doc') return template;
  const spot = spotOf(template, at);
  const narrow = isLabelKind(template.kind);
  const want = narrow ? spot.w : Math.min(spot.w, 90);
  return withItems(template, [
    ...template.items,
    textAt(newItemId(), spot.x, spot.y, fitWidth(template, spot.x, want), narrow ? 6 : 7, `${field.label}：{${field.id}}`, {
      fontSize: narrow ? 9 : 12,
      align: narrow ? 'center' : 'left',
      hideEmpty: field.hideEmpty ?? true,
    }),
  ]);
}

export function addStaticText(template: PrintTemplate, text = '固定文字', at?: { x: number; y: number }): PrintTemplate {
  const spot = spotOf(template, at);
  return withItems(template, [
    ...template.items,
    textAt(newItemId(), spot.x, spot.y, fitWidth(template, spot.x, Math.min(spot.w, 80)), 7, text, { hideEmpty: false }),
  ]);
}

export function addBarcode(template: PrintTemplate, symbology: 'code128' | 'qr', at?: { x: number; y: number }): PrintTemplate {
  const spot = spotOf(template, at);
  const field = preferredBarcodeField(template.kind);
  const h = symbology === 'qr' ? 22 : 16;
  const want = symbology === 'qr' ? 22 : Math.min(spot.w, 50);
  const item: BarcodeItem = {
    id: newItemId(),
    type: 'barcode',
    x: spot.x,
    y: spot.y,
    w: fitWidth(template, spot.x, want),
    h,
    field,
    symbology,
    showValue: true,
  };
  return withItems(template, [...template.items, item]);
}

export function addTable(template: PrintTemplate, at?: { x: number; y: number }): PrintTemplate {
  const spot = spotOf(template, at);
  const existing = defaultTemplate(template.kind).items.find((item) => item.type === 'table');
  const columns = existing && existing.type === 'table'
    ? structuredClone(existing.columns)
    : fieldsOf(template.kind).line.map((field) => col(field.id, field.label, field.align ?? 'left', field.hideEmpty ?? false));
  return withItems(template, [
    ...template.items,
    tableAt(newItemId(), spot.x, spot.y, fitWidth(template, spot.x, spot.w), 40, columns, {
      sortField: existing && existing.type === 'table' ? existing.sortField : '',
      totalField: existing && existing.type === 'table' ? existing.totalField : '',
      totalLabel: existing && existing.type === 'table' ? existing.totalLabel : '',
    }),
  ]);
}

export function addLine(template: PrintTemplate, at?: { x: number; y: number }): PrintTemplate {
  const spot = spotOf(template, at);
  const item: LineItem = { id: newItemId(), type: 'line', x: spot.x, y: spot.y, w: fitWidth(template, spot.x, spot.w), h: 4 };
  return withItems(template, [...template.items, item]);
}

export function replaceItem(template: PrintTemplate, next: DesignItem): PrintTemplate {
  return withItems(
    template,
    template.items.map((item) => (item.id === next.id ? next : item)),
  );
}

export function removeItem(template: PrintTemplate, id: string): PrintTemplate {
  return withItems(
    template,
    template.items.filter((item) => item.id !== id),
  );
}

/** 复制一块，往右下错开 4 mm。后画的盖在上面。 */
export function duplicateItem(template: PrintTemplate, id: string): PrintTemplate {
  const item = template.items.find((entry) => entry.id === id);
  if (!item) return template;
  const copy = structuredClone(item);
  copy.id = newItemId();
  copy.x = num(item.x + 4, item.x, -20, 500);
  copy.y = num(item.y + 4, item.y, -20, 500);
  return withItems(template, [...template.items, copy]);
}

/** 靠内容区的边，或把宽度铺满左右边距之间。动的是存着的坐标。 */
export function alignItem(
  template: PrintTemplate,
  id: string,
  edge: 'left' | 'center' | 'right' | 'top' | 'fill',
): PrintTemplate {
  const item = template.items.find((entry) => entry.id === id);
  if (!item) return template;
  const box = contentBox(template);
  let { x, y, w } = item;
  if (edge === 'left' || edge === 'fill') x = box.x;
  if (edge === 'right') x = box.x + box.w - w;
  if (edge === 'center') x = box.x + (box.w - w) / 2;
  if (edge === 'top') y = box.y;
  if (edge === 'fill') w = box.w;
  return placeGeometry(template, id, { x, y, w, h: item.h });
}

/** 画的时候后写的盖住先写的。已经在最上面就不动。 */
export function bringToFront(template: PrintTemplate, id: string): PrintTemplate {
  const index = template.items.findIndex((entry) => entry.id === id);
  if (index < 0 || index === template.items.length - 1) return template;
  const items = template.items.slice();
  const [item] = items.splice(index, 1);
  items.push(item!);
  return withItems(template, items);
}

export function placeGeometry(
  template: PrintTemplate,
  id: string,
  box: { x: number; y: number; w: number; h: number },
): PrintTemplate {
  return withItems(
    template,
    template.items.map((item) => {
      if (item.id !== id) return item;
      const minH = item.type === 'line' ? 0.2 : 4;
      return {
        ...item,
        x: num(box.x, item.x, -20, 500),
        y: num(box.y, item.y, -20, 500),
        w: num(box.w, item.w, 4, 500),
        h: num(box.h, item.h, minH, 500),
      };
    }),
  );
}

/** 改页边距时，内容跟着挪，纸面留白才是新的边距。 */
export function setPaper(template: PrintTemplate, paper: Partial<PaperSize>, columns?: number): PrintTemplate {
  const nextPaper: PaperSize = {
    widthMm: num(paper.widthMm ?? template.paper.widthMm, template.paper.widthMm, 10, 500),
    heightMm: num(paper.heightMm ?? template.paper.heightMm, template.paper.heightMm, 10, 500),
    marginMm: num(paper.marginMm ?? template.paper.marginMm, template.paper.marginMm, 0, 40),
  };
  const delta = nextPaper.marginMm - template.paper.marginMm;
  const items = delta === 0
    ? template.items
    : template.items.map((item) => ({ ...item, x: num(item.x + delta, item.x, -20, 500), y: num(item.y + delta, item.y, -20, 500) }));
  return { ...template, paper: nextPaper, columns: columns ?? template.columns, items };
}

export function toggleColumn(block: TableItem, field: FieldDef, on: boolean): TableItem {
  if (!on) return { ...block, columns: block.columns.filter((column) => column.field !== field.id) };
  if (block.columns.some((column) => column.field === field.id)) return block;
  return {
    ...block,
    columns: [
      ...block.columns,
      { field: field.id, heading: field.label, align: field.align ?? 'left', width: 0, hideEmpty: field.hideEmpty ?? false },
    ],
  };
}

export function moveColumn(block: TableItem, index: number, delta: -1 | 1): TableItem {
  const next = index + delta;
  if (next < 0 || next >= block.columns.length) return block;
  const columns = block.columns.slice();
  const [item] = columns.splice(index, 1);
  columns.splice(next, 0, item!);
  return { ...block, columns };
}

export function removeColumn(block: TableItem, field: string): TableItem {
  return { ...block, columns: block.columns.filter((column) => column.field !== field) };
}

/** 按字段对调列。列表顺序就是纸上从左到右。 */
export function reorderColumns(block: TableItem, fromField: string, toField: string): TableItem {
  if (fromField === toField) return block;
  const from = block.columns.findIndex((column) => column.field === fromField);
  const to = block.columns.findIndex((column) => column.field === toField);
  if (from < 0 || to < 0) return block;
  const columns = block.columns.slice();
  const [moved] = columns.splice(from, 1);
  columns.splice(to, 0, moved!);
  return { ...block, columns };
}

export function patchColumn(
  block: TableItem,
  field: string,
  patch: Partial<Pick<TableColumn, 'heading' | 'align' | 'width' | 'hideEmpty'>>,
): TableItem {
  return {
    ...block,
    columns: block.columns.map((column) => {
      if (column.field !== field) return column;
      return {
        ...column,
        heading: patch.heading !== undefined ? patch.heading.slice(0, 40) : column.heading,
        align: patch.align ?? column.align,
        width: patch.width !== undefined ? num(patch.width, column.width, 0, 100) : column.width,
        hideEmpty: patch.hideEmpty ?? column.hideEmpty,
      };
    }),
  };
}

/** 列宽是百分比。没写到的列保持原样。 */
export function setColumnWidths(block: TableItem, widths: Record<string, number>): TableItem {
  return {
    ...block,
    columns: block.columns.map((column) => {
      const width = widths[column.field];
      if (width == null || !Number.isFinite(width)) return column;
      return { ...column, width: num(width, column.width, 0, 100) };
    }),
  };
}

export function firstTable(template: PrintTemplate): TableItem | null {
  const found = template.items.find((item) => item.type === 'table');
  return found && found.type === 'table' ? found : null;
}

function sampleOrder(kind: 'order.in' | 'order.out' | 'order.asn' | 'order.return.in' | 'order.return.out'): PrintDoc {
  const inbound = kind === 'order.in' || kind === 'order.asn' || kind === 'order.return.in';
  const title =
    kind === 'order.asn' ? '到货预报 ASN-示例-1'
    : kind === 'order.return.in' ? '客退单 RT-示例-1'
    : kind === 'order.return.out' ? '退供单 RTS-示例-1'
    : inbound ? '入库单 IN-示例-1'
    : '出库单 OUT-示例-1';
  const orderNo =
    kind === 'order.asn' ? 'ASN-示例-1'
    : kind === 'order.return.in' ? 'RT-示例-1'
    : kind === 'order.return.out' ? 'RTS-示例-1'
    : inbound ? 'IN-示例-1'
    : 'OUT-示例-1';
  return {
    fields: {
      title,
      orderNo,
      createdAt: '2026-11-29 09:00:00',
      state: kind === 'order.asn' ? '已预报' : '已创建',
      partnerName: inbound ? '示例供应商' : '示例客户',
      partnerCode: inbound ? 'S-1' : 'C-1',
      returnOfOrderNo: kind === 'order.return.in' ? 'OUT-示例-1' : kind === 'order.return.out' ? 'IN-示例-1' : '',
      expectedAt: kind === 'order.in' || kind === 'order.asn' ? '2026-12-01' : '',
      note: '示例备注',
    },
    lines: [
      {
        skuCode: 'A-1',
        name: '示例螺丝',
        quantity: '10 箱',
        unitPrice: '1.50',
        amount: '15.00',
        batchNo: 'B-9',
        batchExpiryDate: inbound ? '2027-06-01' : '',
        locationCode: 'A-01',
        serials: '',
      },
    ],
    totals: { amount: '15.00（单价按基本单位）' },
  };
}

export function sampleDoc(kind: PrintKind): PrintDoc {
  if (kind === 'order.in' || kind === 'order.out' || kind === 'order.asn' || kind === 'order.return.in' || kind === 'order.return.out') {
    return sampleOrder(kind);
  }
  if (kind === 'wave') {
    return {
      fields: {
        title: '波次 WV-示例-1',
        waveNo: 'WV-示例-1',
        orderNos: 'OUT-示例-1、OUT-示例-2',
        pickingNo: '',
        createdAt: '2026-11-29 10:00:00',
        state: '待拣',
        note: '',
      },
      lines: [
        {
          locationCode: 'A-01',
          skuCode: 'A-1',
          skuName: '示例螺丝',
          batchNo: 'B-9',
          quantity: '10',
          orderDetail: 'OUT-示例-1 6、OUT-示例-2 4',
        },
        {
          locationCode: 'B-02',
          skuCode: 'B-2',
          skuName: '示例螺母',
          batchNo: '未指定批次',
          quantity: '2.5 kg',
          orderDetail: 'OUT-示例-1 2.5 kg',
        },
      ],
      totals: {},
    };
  }
  if (kind === 'stocktake') {
    return {
      fields: {
        title: '盘点单 ST-示例-1',
        stocktakeNo: 'ST-示例-1',
        createdAt: '2026-11-29 11:00:00',
        state: '盘点中',
        scope: '全场',
        progress: '0/2',
        note: '',
      },
      lines: [
        { skuCode: 'A-1', name: '示例螺丝', locationCode: 'A-01', batchNo: 'B-9', expectedQty: '10', countedQty: '________', delta: '________' },
        { skuCode: 'B-2', name: '示例螺母', locationCode: 'B-02', batchNo: '未指定批次', expectedQty: '2.5 kg', countedQty: '________', delta: '________' },
      ],
      totals: {},
    };
  }
  if (kind === 'transfer') {
    return {
      fields: {
        title: '调拨单 TR-示例-1',
        transferNo: 'TR-示例-1',
        createdAt: '2026-11-29 12:00:00',
        state: '新建',
        fromWarehouse: '主仓',
        toWarehouse: '辅仓',
        note: '',
      },
      lines: [
        { skuCode: 'A-1', name: '示例螺丝', fromLocationCode: 'A-01', toLocationCode: 'C-01', batchNo: 'B-9', quantity: '10' },
      ],
      totals: {},
    };
  }
  if (kind === 'scrap') {
    return {
      fields: {
        title: '报损单 SC-示例-1',
        scrapNo: 'SC-示例-1',
        createdAt: '2026-11-29 13:00:00',
        state: '待确认',
        note: '破损',
      },
      lines: [
        { skuCode: 'A-1', name: '示例螺丝', locationCode: 'A-01', batchNo: 'B-9', quantity: '1' },
      ],
      totals: {},
    };
  }
  if (kind === 'picking') {
    return {
      fields: {
        title: '拣货单 PK-示例-1',
        pickingNo: 'PK-示例-1',
        orderNos: 'OUT-示例-1',
        createdAt: '2026-11-29 09:30:00',
        state: '拣货中',
        note: '',
      },
      lines: [
        {
          mark: '□',
          skuCode: 'A-1',
          skuName: '示例螺丝',
          suggestedLocationCode: 'A-01',
          suggestedBatchNo: 'B-9',
          qtyToPick: '3',
          pickedQty: '0',
          orderNo: 'OUT-示例-1',
        },
        {
          mark: '□',
          skuCode: 'B-2',
          skuName: '示例螺母',
          suggestedLocationCode: 'B-02',
          suggestedBatchNo: 'B-1',
          qtyToPick: '2.5 kg',
          pickedQty: '0',
          orderNo: 'OUT-示例-1',
        },
      ],
      totals: {},
    };
  }
  if (kind === 'label.location') {
    return { fields: { value: 'A-01', code: 'A-01', title: '收货区 01', warehouse: '主仓' }, lines: [], totals: {} };
  }
  if (kind === 'label.lpn') {
    return { fields: { value: 'LPN-1', code: 'LPN-1', title: '库位 A-01', lineCount: '2' }, lines: [], totals: {} };
  }
  return {
    fields: { value: '6901234567890', code: 'SKU-1', title: '示例螺丝', unit: '个' },
    lines: [],
    totals: {},
  };
}

/**
 * 打印版式。单据和标签共用一套块：文字、条码、明细表、空白。
 * 没存过的种类用内置版式，打出来和原来的固定纸样一致。
 * 纸张的 marginMm：单据是打印页边距，标签是标签内边距。
 */

export type PrintKind =
  | 'order.in'
  | 'order.out'
  | 'picking'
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

export interface TextBlock {
  id: string;
  type: 'text';
  /** 空字符串 = 固定文字，用 text */
  field: string;
  text: string;
  showLabel: boolean;
  label: string;
  fontSize: number;
  bold: boolean;
  align: Align;
  /** 24 栅格里占几格。24 = 整行，12 = 半行 */
  span: 12 | 24;
  hideEmpty: boolean;
}

export interface BarcodeBlock {
  id: string;
  type: 'barcode';
  field: string;
  symbology: 'code128' | 'qr';
  heightMm: number;
  showValue: boolean;
  align: Align;
}

export interface TableColumn {
  field: string;
  heading: string;
  align: Align;
  /** 0 = 自动，其余是百分比 */
  width: number;
  hideEmpty: boolean;
}

export interface TableBlock {
  id: string;
  type: 'table';
  fontSize: number;
  /** 空 = 保持原顺序 */
  sortField: string;
  columns: TableColumn[];
  /** 空 = 不印合计 */
  totalField: string;
  totalLabel: string;
}

export interface SpacerBlock {
  id: string;
  type: 'spacer';
  heightMm: number;
}

export type PrintBlock = TextBlock | BarcodeBlock | TableBlock | SpacerBlock;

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
  blocks: PrintBlock[];
}

export interface PrintDoc {
  fields: Record<string, string>;
  lines: Record<string, string>[];
  totals: Record<string, string>;
}

export const PRINT_KINDS: readonly PrintKind[] = [
  'order.in',
  'order.out',
  'picking',
  'label.sku',
  'label.location',
  'label.lpn',
];

export const KIND_LABEL: Record<PrintKind, string> = {
  'order.in': '入库单',
  'order.out': '出库单',
  picking: '拣货单',
  'label.sku': '商品标签',
  'label.location': '库位标签',
  'label.lpn': '托盘标签',
};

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
  if (kind === 'order.in' || kind === 'order.out') return { doc: ORDER_DOC, line: ORDER_LINE };
  if (kind === 'picking') return { doc: PICK_DOC, line: PICK_LINE };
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
  if (isLabelKind(kind)) return 'value';
  return 'orderNo';
}

let blockSeq = 0;

export function newBlockId(): string {
  blockSeq += 1;
  return `b${Date.now().toString(36)}${blockSeq}`;
}

function clamp(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function alignOf(value: unknown, fallback: Align): Align {
  return value === 'center' || value === 'right' || value === 'left' ? value : fallback;
}

function textBlock(id: string, field: string, label: string, extra: Partial<TextBlock> = {}): TextBlock {
  return {
    id,
    type: 'text',
    field,
    text: '',
    showLabel: field !== '',
    label,
    fontSize: 12,
    bold: false,
    align: 'left',
    span: 12,
    hideEmpty: field !== '',
    ...extra,
  };
}

function staticBlock(id: string, text: string): TextBlock {
  return textBlock(id, '', '', { text, showLabel: false, hideEmpty: false, span: 24 });
}

function col(field: string, heading: string, align: Align = 'left', hideEmpty = false): TableColumn {
  return { field, heading, align, width: 0, hideEmpty };
}

function tableBlock(id: string, columns: TableColumn[], extra: Partial<TableBlock> = {}): TableBlock {
  return { id, type: 'table', fontSize: 12, sortField: '', columns, totalField: '', totalLabel: '', ...extra };
}

function spacer(id: string, heightMm = 8): SpacerBlock {
  return { id, type: 'spacer', heightMm };
}

function barcode(id: string, field: string): BarcodeBlock {
  return { id, type: 'barcode', field, symbology: 'code128', heightMm: 16, showValue: true, align: 'center' };
}

function labelText(id: string, field: string): TextBlock {
  return textBlock(id, field, '', { showLabel: false, hideEmpty: false, align: 'center', span: 24, fontSize: 9 });
}

function orderBlocks(prefix: string, locationHeading: string, withExpiry: boolean): PrintBlock[] {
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
  return [
    textBlock(`${prefix}-title`, 'title', '', { showLabel: false, hideEmpty: false, bold: true, fontSize: 18, span: 24 }),
    textBlock(`${prefix}-created`, 'createdAt', '创建时间', { hideEmpty: false, span: 24 }),
    textBlock(`${prefix}-return`, 'returnOfOrderNo', '原单号'),
    ...(withExpiry ? [textBlock(`${prefix}-expected`, 'expectedAt', '预计到货')] : []),
    textBlock(`${prefix}-partner`, 'partnerName', '往来单位'),
    textBlock(`${prefix}-note`, 'note', '备注'),
    tableBlock(`${prefix}-table`, columns, { totalField: 'amount', totalLabel: '金额合计' }),
    spacer(`${prefix}-gap`),
    staticBlock(`${prefix}-sign`, '签收人签字：______________　　日期：______________'),
  ];
}

const DEFAULTS: Record<PrintKind, PrintTemplate> = {
  'order.in': { kind: 'order.in', paper: A4, columns: 1, blocks: orderBlocks('in', '目标库位', true) },
  'order.out': { kind: 'order.out', paper: A4, columns: 1, blocks: orderBlocks('out', '库位', false) },
  picking: {
    kind: 'picking',
    paper: A4,
    columns: 1,
    blocks: [
      textBlock('pk-title', 'title', '', { showLabel: false, hideEmpty: false, bold: true, fontSize: 18, span: 24 }),
      textBlock('pk-orders', 'orderNos', '关联出库单', { hideEmpty: false, span: 24 }),
      textBlock('pk-created', 'createdAt', '创建时间', { hideEmpty: false }),
      textBlock('pk-state', 'state', '状态', { hideEmpty: false }),
      textBlock('pk-note', 'note', '备注'),
      tableBlock(
        'pk-table',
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
      spacer('pk-gap'),
      staticBlock('pk-sign', '拣货人签字：______________　　日期：______________'),
    ],
  },
  'label.sku': {
    kind: 'label.sku',
    paper: LABEL_PAPER,
    columns: 3,
    blocks: [barcode('sku-code', 'value'), labelText('sku-sku', 'code'), labelText('sku-name', 'title')],
  },
  'label.location': {
    kind: 'label.location',
    paper: LABEL_PAPER,
    columns: 3,
    blocks: [barcode('loc-code', 'value'), labelText('loc-code-text', 'code'), labelText('loc-name', 'title')],
  },
  'label.lpn': {
    kind: 'label.lpn',
    paper: LABEL_PAPER,
    columns: 3,
    blocks: [barcode('lpn-code', 'value'), labelText('lpn-code-text', 'code'), labelText('lpn-name', 'title')],
  },
};

export function defaultTemplate(kind: PrintKind): PrintTemplate {
  return structuredClone(DEFAULTS[kind]);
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
    width: clamp(source.width, 0, 0, 80),
    hideEmpty: typeof source.hideEmpty === 'boolean' ? source.hideEmpty : (known.hideEmpty ?? false),
  };
}

function parseBlock(kind: PrintKind, raw: unknown, index: number): PrintBlock | null {
  const source = asRecord(raw);
  if (!source) return null;
  const id = typeof source.id === 'string' && source.id.trim() ? source.id.trim().slice(0, 40) : `block-${index}`;
  if (source.type === 'spacer') {
    return { id, type: 'spacer', heightMm: clamp(source.heightMm, 8, 1, 80) };
  }
  if (source.type === 'text') {
    const field = typeof source.field === 'string' ? source.field : '';
    if (field && !fieldById(kind, field)) return null;
    const span = source.span === 12 ? 12 : 24;
    return {
      id,
      type: 'text',
      field,
      text: typeof source.text === 'string' ? source.text.slice(0, 200) : '',
      showLabel: field ? source.showLabel !== false : false,
      label: typeof source.label === 'string' ? source.label.slice(0, 40) : '',
      fontSize: clamp(source.fontSize, 12, 8, 36),
      bold: source.bold === true,
      align: alignOf(source.align, 'left'),
      span,
      hideEmpty: source.hideEmpty === true,
    };
  }
  if (source.type === 'barcode') {
    const field = typeof source.field === 'string' ? source.field : '';
    if (!fieldById(kind, field)) return null;
    return {
      id,
      type: 'barcode',
      field,
      symbology: source.symbology === 'qr' ? 'qr' : 'code128',
      heightMm: clamp(source.heightMm, 16, 8, 80),
      showValue: source.showValue !== false,
      align: alignOf(source.align, 'center'),
    };
  }
  if (source.type === 'table') {
    const columns = Array.isArray(source.columns)
      ? source.columns.map((item) => parseColumn(kind, item)).filter((item): item is TableColumn => item !== null)
      : [];
    const sortField = typeof source.sortField === 'string' && fieldById(kind, source.sortField) ? source.sortField : '';
    const totalField = typeof source.totalField === 'string' && fieldById(kind, source.totalField) ? source.totalField : '';
    return {
      id,
      type: 'table',
      fontSize: clamp(source.fontSize, 12, 8, 24),
      sortField,
      columns,
      totalField,
      totalLabel: typeof source.totalLabel === 'string' ? source.totalLabel.slice(0, 40) : '',
    };
  }
  return null;
}

/** 不是对象就当没存过。块写错的丢掉，其余留下。 */
export function parseTemplate(kind: PrintKind, raw: unknown): PrintTemplate | null {
  const source = asRecord(raw);
  if (!source) return null;
  const fallback = DEFAULTS[kind];
  const paperRaw = asRecord(source.paper);
  const blocks = Array.isArray(source.blocks)
    ? source.blocks.map((item, index) => parseBlock(kind, item, index)).filter((item): item is PrintBlock => item !== null)
    : structuredClone(fallback.blocks);
  const seen = new Set<string>();
  for (const block of blocks) {
    if (seen.has(block.id)) block.id = `${block.id}-${seen.size}`;
    seen.add(block.id);
  }
  return {
    kind,
    paper: {
      widthMm: clamp(paperRaw?.widthMm, fallback.paper.widthMm, 10, 500),
      heightMm: clamp(paperRaw?.heightMm, fallback.paper.heightMm, 10, 500),
      marginMm: clamp(paperRaw?.marginMm, fallback.paper.marginMm, 0, 40),
    },
    columns: clamp(source.columns, fallback.columns, 1, 6),
    blocks,
  };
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
  if (before.paper.marginMm !== after.paper.marginMm) {
    bits.push(`边距改为 ${after.paper.marginMm} mm`);
  }
  if (before.columns !== after.columns) bits.push(`每行改为 ${after.columns} 张`);
  if (JSON.stringify(before.blocks) !== JSON.stringify(after.blocks)) bits.push('字段和排版改了');
  return bits.join('，') || '版式改了';
}

export function paperPresetKey(paper: PaperSize): string {
  const found = PAPER_PRESETS.find((preset) => preset.widthMm === paper.widthMm && preset.heightMm === paper.heightMm);
  return found?.key ?? 'custom';
}

export function moveBlock(template: PrintTemplate, index: number, delta: -1 | 1): PrintTemplate {
  const next = index + delta;
  if (next < 0 || next >= template.blocks.length) return template;
  const blocks = template.blocks.slice();
  const [item] = blocks.splice(index, 1);
  blocks.splice(next, 0, item!);
  return { ...template, blocks };
}

export function removeBlock(template: PrintTemplate, id: string): PrintTemplate {
  return { ...template, blocks: template.blocks.filter((block) => block.id !== id) };
}

export function toggleColumn(block: TableBlock, field: FieldDef, on: boolean): TableBlock {
  if (!on) return { ...block, columns: block.columns.filter((column) => column.field !== field.id) };
  if (block.columns.some((column) => column.field === field.id)) return block;
  return {
    ...block,
    columns: [
      ...block.columns,
      {
        field: field.id,
        heading: field.label,
        align: field.align ?? 'left',
        width: 0,
        hideEmpty: field.hideEmpty ?? false,
      },
    ],
  };
}

export function moveColumn(block: TableBlock, index: number, delta: -1 | 1): TableBlock {
  const next = index + delta;
  if (next < 0 || next >= block.columns.length) return block;
  const columns = block.columns.slice();
  const [item] = columns.splice(index, 1);
  columns.splice(next, 0, item!);
  return { ...block, columns };
}

export function nextUnusedDocField(kind: PrintKind, template: PrintTemplate): string | null {
  const used = new Set<string>();
  for (const block of template.blocks) {
    if ((block.type === 'text' || block.type === 'barcode') && block.field) used.add(block.field);
  }
  return fieldsOf(kind).doc.find((field) => !used.has(field.id))?.id ?? null;
}

export function newTextBlock(kind: PrintKind, fieldId: string): TextBlock {
  const field = fieldById(kind, fieldId);
  return {
    id: newBlockId(),
    type: 'text',
    field: fieldId,
    text: '',
    showLabel: true,
    label: field?.label ?? '',
    fontSize: isLabelKind(kind) ? 9 : 12,
    bold: false,
    align: isLabelKind(kind) ? 'center' : 'left',
    span: 24,
    hideEmpty: field?.hideEmpty ?? true,
  };
}

export function newStaticBlock(): TextBlock {
  return {
    id: newBlockId(),
    type: 'text',
    field: '',
    text: '固定文字',
    showLabel: false,
    label: '',
    fontSize: 12,
    bold: false,
    align: 'left',
    span: 24,
    hideEmpty: false,
  };
}

export function newBarcodeBlock(kind: PrintKind): BarcodeBlock {
  return { ...barcode(newBlockId(), preferredBarcodeField(kind)) };
}

export function newTableBlock(kind: PrintKind): TableBlock {
  const existing = defaultTemplate(kind).blocks.find((block) => block.type === 'table');
  if (existing && existing.type === 'table') return { ...structuredClone(existing), id: newBlockId() };
  return tableBlock(newBlockId(), []);
}

export function newSpacer(): SpacerBlock {
  return spacer(newBlockId(), 6);
}

function sampleOrder(kind: 'order.in' | 'order.out'): PrintDoc {
  const inbound = kind === 'order.in';
  return {
    fields: {
      title: inbound ? '入库单 IN-示例-1' : '出库单 OUT-示例-1',
      orderNo: inbound ? 'IN-示例-1' : 'OUT-示例-1',
      createdAt: '2026-11-29 09:00:00',
      state: '已创建',
      partnerName: inbound ? '示例供应商' : '示例客户',
      partnerCode: inbound ? 'S-1' : 'C-1',
      returnOfOrderNo: '',
      expectedAt: inbound ? '2026-12-01' : '',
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
  if (kind === 'order.in' || kind === 'order.out') return sampleOrder(kind);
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

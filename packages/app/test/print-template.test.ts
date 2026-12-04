import { describe, expect, it } from 'vitest';
import {
  PRINT_KINDS,
  addDocField,
  alignItem,
  bringToFront,
  defaultTemplate,
  duplicateItem,
  parseTemplate,
  placeItems,
  readTemplate,
  sameTemplate,
  sampleDoc,
  templatesToStore,
  moveColumn,
  reorderColumns,
  setColumnWidths,
  orderPrintKind,
  toggleColumn,
  fieldById,
  type PrintKind,
  type PrintTemplate,
  type TableItem,
} from '../src/lib/print-template';

function everyKind(patch: Partial<Record<PrintKind, PrintTemplate>> = {}): Record<PrintKind, PrintTemplate> {
  return Object.fromEntries(PRINT_KINDS.map((kind) => [kind, patch[kind] ?? defaultTemplate(kind)])) as Record<PrintKind, PrintTemplate>;
}

describe('打印版式', () => {
  it('内置出库单没有效期列，入库单有', () => {
    const column = (kind: 'order.in' | 'order.out') => {
      const table = defaultTemplate(kind).items.find((item) => item.type === 'table');
      if (!table || table.type !== 'table') throw new Error('table');
      return table.columns.map((item) => item.field);
    };
    expect(column('order.out')).not.toContain('batchExpiryDate');
    expect(column('order.in')).toContain('batchExpiryDate');
  });

  it('内置版式写回去再读，和默认一样', () => {
    for (const kind of PRINT_KINDS) {
      const original = defaultTemplate(kind);
      const parsed = parseTemplate(kind, JSON.parse(JSON.stringify(original)));
      expect(parsed).not.toBeNull();
      expect(sameTemplate(parsed!, original)).toBe(true);
    }
  });

  it('没存过或写坏了就用内置版式，改过的种类才落盘', () => {
    expect(readTemplate(undefined, 'order.out').paper.widthMm).toBe(210);
    expect(readTemplate({ printTemplates: { 'order.out': '坏的' } }, 'order.out').paper.widthMm).toBe(210);
    const custom = defaultTemplate('label.sku');
    custom.paper = { widthMm: 40, heightMm: 25, marginMm: 1 };
    const read = readTemplate({ printTemplates: { 'label.sku': custom } }, 'label.sku');
    expect(read.paper.widthMm).toBe(40);
    expect(Object.keys(templatesToStore(everyKind({ 'label.sku': custom })))).toEqual(['label.sku']);
    expect(Object.keys(templatesToStore(everyKind()))).toEqual([]);
  });

  it('可以拿掉一列，也可以把没占用的字段放到纸上', () => {
    const table = defaultTemplate('order.in').items.find((item) => item.type === 'table');
    if (!table || table.type !== 'table') throw new Error('table');
    const field = fieldById('order.in', 'batchExpiryDate');
    if (!field) throw new Error('field');
    const next = toggleColumn(table, field, false);
    expect(next.columns.map((column) => column.field)).not.toContain('batchExpiryDate');
    const added = addDocField(defaultTemplate('order.out'), 'orderNo');
    const text = added.items.find((item) => item.type === 'text' && item.text.includes('{orderNo}'));
    expect(text && text.type === 'text' ? text.text : '').toContain('单号：{orderNo}');
  });

  it('拖到指定毫米，也能靠齐、铺满和复制', () => {
    const base = defaultTemplate('order.out');
    const dropped = addDocField(base, 'orderNo', { x: 30, y: 40 });
    const text = dropped.items.find((item) => item.type === 'text' && item.text.includes('{orderNo}'));
    if (!text) throw new Error('text');
    expect(text).toMatchObject({ x: 30, y: 40 });
    const aligned = alignItem(dropped, text.id, 'left');
    expect(aligned.items.find((item) => item.id === text.id)).toMatchObject({ x: base.paper.marginMm });
    const filled = alignItem(dropped, text.id, 'fill');
    const wide = filled.items.find((item) => item.id === text.id);
    expect(wide).toMatchObject({ x: base.paper.marginMm, w: base.paper.widthMm - base.paper.marginMm * 2 });
    const copied = duplicateItem(aligned, text.id);
    expect(copied.items.filter((item) => item.type === 'text' && item.text.includes('{orderNo}'))).toHaveLength(2);
    const front = bringToFront(dropped, dropped.items[0]!.id);
    expect(front.items[front.items.length - 1]?.id).toBe(dropped.items[0]!.id);
  });

  it('退货和预报用自己的版式，盘点单留着实盘空格', () => {
    expect(orderPrintKind({ direction: 'in', state: 'announced' })).toBe('order.asn');
    expect(orderPrintKind({ direction: 'in', state: 'received', returnOfOrderNo: 'OUT-1' })).toBe('order.return.in');
    expect(orderPrintKind({ direction: 'out', state: 'created', returnOfOrderNo: 'IN-1' })).toBe('order.return.out');
    expect(orderPrintKind({ direction: 'in', state: 'received' })).toBe('order.in');
    const table = defaultTemplate('stocktake').items.find((item) => item.type === 'table');
    if (!table || table.type !== 'table') throw new Error('table');
    expect(table.columns.map((column) => column.field)).toContain('countedQty');
    expect(sampleDoc('stocktake').lines[0]?.countedQty).toBe('________');
    expect(defaultTemplate('order.out').items.some((item) => item.type === 'text' && item.text.includes('效期'))).toBe(false);
  });

  it('明细列从左到右排，左移和列宽写回这一列', () => {
    const table = defaultTemplate('order.out').items.find((item) => item.type === 'table');
    if (!table || table.type !== 'table') throw new Error('table');
    const nameAt = table.columns.findIndex((column) => column.field === 'name');
    const moved = moveColumn(table, nameAt, -1);
    expect(moved.columns[0]?.field).toBe('name');
    expect(moved.columns[1]?.field).toBe('skuCode');
    const restored = reorderColumns(moved, 'name', 'skuCode');
    expect(restored.columns[0]?.field).toBe('skuCode');
    const sized = setColumnWidths(restored, { skuCode: 30 });
    expect(sized.columns.find((column) => column.field === 'skuCode')?.width).toBe(30);
    expect(sized.columns.find((column) => column.field === 'name')?.width).toBe(0);
  });

  it('明细超出表格高度时，下面的签字下移', () => {
    const template = defaultTemplate('order.out');
    const table = template.items.find((item) => item.type === 'table');
    if (!table || table.type !== 'table') throw new Error('table');
    const short: TableItem = { ...table, h: 10 };
    const doc = sampleDoc('order.out');
    doc.lines = Array.from({ length: 8 }, () => doc.lines[0]!);
    const placed = placeItems({ ...template, items: template.items.map((item) => (item.id === short.id ? short : item)) }, doc);
    const sign = placed.find((entry) => entry.item.id === 'out-sign');
    const box = placed.find((entry) => entry.item.id === short.id);
    expect(box?.h).toBeGreaterThan(10);
    expect(sign?.y).toBeGreaterThan(154);
  });

  it('旧的块列表还能读出字段', () => {
    const parsed = parseTemplate('order.out', {
      paper: { widthMm: 210, heightMm: 297, marginMm: 12 },
      columns: 1,
      blocks: [
        { id: 't', type: 'text', field: 'title', text: '', showLabel: false, label: '', fontSize: 18, bold: true, align: 'center', span: 24, hideEmpty: false },
        {
          id: 'tb',
          type: 'table',
          fontSize: 12,
          sortField: '',
          columns: [{ field: 'skuCode', heading: 'SKU', align: 'left', width: 0, hideEmpty: false }],
          totalField: '',
          totalLabel: '',
        },
      ],
    });
    const title = parsed?.items.find((item) => item.id === 't');
    const table = parsed?.items.find((item) => item.id === 'tb');
    expect(title && title.type === 'text' ? title.text : '').toBe('{title}');
    expect(table && table.type === 'table' ? table.columns.map((column) => column.field) : []).toEqual(['skuCode']);
  });
});

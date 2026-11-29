import { describe, expect, it } from 'vitest';
import {
  PRINT_KINDS,
  defaultTemplate,
  moveBlock,
  parseTemplate,
  readTemplate,
  sameTemplate,
  templatesToStore,
  toggleColumn,
  fieldById,
} from '../src/lib/print-template';

describe('打印版式', () => {
  it('内置出库单没有效期列，入库单有', () => {
    const column = (kind: 'order.in' | 'order.out') => {
      const table = defaultTemplate(kind).blocks.find((block) => block.type === 'table');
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
    const shown = {
      'order.in': defaultTemplate('order.in'),
      'order.out': defaultTemplate('order.out'),
      picking: defaultTemplate('picking'),
      'label.sku': custom,
      'label.location': defaultTemplate('label.location'),
      'label.lpn': defaultTemplate('label.lpn'),
    };
    expect(Object.keys(templatesToStore(shown))).toEqual(['label.sku']);
    expect(Object.keys(templatesToStore({
      'order.in': defaultTemplate('order.in'),
      'order.out': defaultTemplate('order.out'),
      picking: defaultTemplate('picking'),
      'label.sku': defaultTemplate('label.sku'),
      'label.location': defaultTemplate('label.location'),
      'label.lpn': defaultTemplate('label.lpn'),
    }))).toEqual([]);
  });

  it('可以调块的顺序，也可以拿掉一列', () => {
    const moved = moveBlock(defaultTemplate('order.out'), 0, 1);
    expect(moved.blocks[1]?.id).toBe('out-title');
    const table = defaultTemplate('order.in').blocks.find((block) => block.type === 'table');
    if (!table || table.type !== 'table') throw new Error('table');
    const field = fieldById('order.in', 'batchExpiryDate');
    if (!field) throw new Error('field');
    const next = toggleColumn(table, field, false);
    expect(next.columns.map((column) => column.field)).not.toContain('batchExpiryDate');
  });
});

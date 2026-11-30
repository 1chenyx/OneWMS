import { describe, expect, it } from 'vitest';
import {
  countBody,
  nextUncounted,
  openCounts,
  parseCountQty,
  readCountList,
  readCountSheet,
  type CountLine,
} from '../src/stocktake/model.js';

function line(patch: Partial<CountLine> = {}): CountLine {
  return {
    skuCode: 'A-1',
    name: '螺丝',
    locationCode: 'A-01',
    batchNo: 'DEFAULT',
    unit: '个',
    expectedQty: 4,
    countedQty: null,
    ...patch,
  };
}

describe('盘点录入', () => {
  it('只留下还在盘的单，下一行是还没数的', () => {
    expect(
      openCounts([
        { stocktakeNo: 'ST-1', state: 'created', note: null, scope: '全场', lineCount: 1, countedCount: 0 },
        { stocktakeNo: 'ST-2', state: 'closed', note: null, scope: ['A-01'], lineCount: 1, countedCount: 1 },
      ]).map((row) => row.stocktakeNo),
    ).toEqual(['ST-1']);
    const lines = [line({ countedQty: 4 }), line({ skuCode: 'B-2', locationCode: 'B-02' })];
    expect(nextUncounted(lines)?.skuCode).toBe('B-2');
    expect(nextUncounted([line({ countedQty: 0 })])).toBeNull();
  });

  it('实盘数量可以是 0，最多三位小数', () => {
    expect(parseCountQty('0')).toEqual({ ok: true, qty: 0 });
    expect(parseCountQty('1.25')).toEqual({ ok: true, qty: 1.25 });
    expect(parseCountQty('')).toEqual({ ok: false, message: '填实盘数量' });
    expect(parseCountQty('-1').ok).toBe(false);
    expect(parseCountQty('1.0001').ok).toBe(false);
  });

  it('提交只带这一桶的实盘数', () => {
    expect(countBody(line(), 3)).toEqual({
      skuCode: 'A-1',
      locationCode: 'A-01',
      batchNo: 'DEFAULT',
      countedQty: 3,
    });
  });
});

describe('盘点读数', () => {
  it('清单认范围，明细认行', () => {
    const list = readCountList([
      { stocktakeNo: 'ST-1', state: 'created', scope: '全场', lineCount: 1, countedCount: 0 },
    ]);
    expect(list?.[0]?.scope).toBe('全场');
    const sheet = readCountSheet({
      stocktakeNo: 'ST-1',
      state: 'created',
      scope: ['A-01'],
      lineCount: 1,
      countedCount: 0,
      lines: [
        {
          skuCode: 'A-1',
          name: '螺丝',
          locationCode: 'A-01',
          batchNo: 'DEFAULT',
          unit: null,
          expectedQty: 4,
          countedQty: null,
        },
      ],
    });
    expect(sheet?.lines[0]?.expectedQty).toBe(4);
    expect(readCountSheet({ stocktakeNo: 'ST-1', state: 'created', scope: '全场' })).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { allDone, lineDone, nextOpenLine, pickBody, readPick, readPickList, remaining, type PickLine } from '../src/pick/model.js';

function line(patch: Partial<PickLine> = {}): PickLine {
  return {
    orderNo: 'OUT-1',
    skuCode: 'A-1',
    skuName: '螺丝',
    unit: '个',
    qtyToPick: 2,
    pickedQty: 0,
    suggestedLocationCode: 'A-01',
    suggestedBatchNo: 'B1',
    ...patch,
  };
}

describe('拣货进度', () => {
  it('没拣满的行还在，拣满之后可以关单', () => {
    const lines = [line(), line({ skuCode: 'A-2', pickedQty: 2 })];
    expect(lineDone(lines[0]!)).toBe(false);
    expect(lineDone(lines[1]!)).toBe(true);
    expect(remaining(lines).map((row) => row.skuCode)).toEqual(['A-1']);
    expect(nextOpenLine(lines)?.skuCode).toBe('A-1');
    expect(allDone(lines)).toBe(false);
    expect(allDone([line({ pickedQty: 2 })])).toBe(true);
    expect(allDone([])).toBe(false);
  });

  it('提交按应拣数量写回建议库位和批次', () => {
    expect(pickBody(line())).toEqual({
      orderNo: 'OUT-1',
      skuCode: 'A-1',
      suggestedBatchNo: 'B1',
      pickedQty: 2,
      locationCode: 'A-01',
      pickedBatchNo: 'B1',
    });
  });
});

describe('拣货读数', () => {
  it('清单和明细都要有单号、状态和行', () => {
    const body = [
      {
        pickingNo: 'PK-1',
        state: 'created',
        note: null,
        lines: [
          {
            orderNo: 'OUT-1',
            skuCode: 'A-1',
            skuName: '螺丝',
            unit: '个',
            qtyToPick: 2,
            pickedQty: 0,
            suggestedLocationCode: 'A-01',
            suggestedBatchNo: 'DEFAULT',
          },
        ],
      },
    ];
    expect(readPickList(body)?.[0]?.pickingNo).toBe('PK-1');
    expect(readPick(body[0])?.lines[0]?.skuCode).toBe('A-1');
    expect(readPickList({})).toBeNull();
    expect(readPick({ pickingNo: 'PK-1', state: 'created', lines: [{}] })).toBeNull();
  });
});

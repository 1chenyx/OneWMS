import { describe, it, expect } from 'vitest';
import { TOOL_RESULT_CHAR_BUDGET } from '../src/model-history.js';
import { MODEL_LIST_DETAIL_ROWS, projectForModel } from '../src/model-view.js';

describe('projectForModel', () => {
  it('丢掉空值和已有编码旁边的内部 id，保留下一步要用的编号', () => {
    const out = projectForModel(
      {
        skuId: 'internal',
        skuCode: 'A-1',
        name: '螺丝',
        batchExpiryDate: null,
        locationName: '',
        quantity: 0,
        holdId: 'h1',
      },
      TOOL_RESULT_CHAR_BUDGET,
    );
    expect(out).toEqual({ skuCode: 'A-1', name: '螺丝', quantity: 0, holdId: 'h1' });
  });

  it('短列表保留行内明细', () => {
    const out = projectForModel(
      [
        {
          skuCode: 'A-1',
          byLocation: [{ locationCode: 'A-01', quantity: 2, batches: [{ batchNo: 'DEFAULT', batchExpiryDate: null }] }],
        },
      ],
      TOOL_RESULT_CHAR_BUDGET,
    );
    expect(out).toEqual([
      { skuCode: 'A-1', byLocation: [{ locationCode: 'A-01', quantity: 2, batches: [{ batchNo: 'DEFAULT' }] }] },
    ]);
  });

  it('长列表把行内明细收成个数', () => {
    const rows = Array.from({ length: MODEL_LIST_DETAIL_ROWS + 1 }, (_, i) => ({
      skuId: `id-${i}`,
      skuCode: `S-${i}`,
      total: i,
      byLocation: [{ locationCode: 'A-01', quantity: i, batches: [{ batchNo: 'DEFAULT', quantity: i }] }],
    }));
    const out = projectForModel(rows, TOOL_RESULT_CHAR_BUDGET) as {
      rows: Array<{ skuCode: string; skuId?: string; byLocation: number }>;
      note: string;
    };
    expect(out.rows).toHaveLength(rows.length);
    expect(out.rows[0]).toEqual({ skuCode: 'S-0', total: 0, byLocation: 1 });
    expect(JSON.stringify(out)).not.toContain('id-0');
    expect(out.note).toContain('收成个数');
  });

  it('放不下时按整行丢掉尾部，保留清单自己的 total', () => {
    const rows = Array.from({ length: 40 }, (_, i) => ({
      orderNo: `IN-${i}`,
      state: 'created',
      partnerCode: null,
      detail: 'x'.repeat(180),
    }));
    const out = projectForModel(
      { total: 100, limit: 40, offset: 0, hasMore: true, rows },
      TOOL_RESULT_CHAR_BUDGET,
    ) as { total: number; rows: unknown[]; shown: number; omitted: number; note: string };
    expect(out.total).toBe(100);
    expect(out.shown).toBeGreaterThan(0);
    expect(out.shown).toBeLessThan(rows.length);
    expect(out.rows).toHaveLength(out.shown);
    expect(out.omitted).toBe(rows.length - out.shown);
    expect(out.note).toContain('前面这些行');
    expect(JSON.stringify(out).length).toBeLessThanOrEqual(TOOL_RESULT_CHAR_BUDGET);
  });
});

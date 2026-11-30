import { describe, it, expect } from 'vitest';
import type { Sku } from '../src/api/client';
import { findScanTarget } from '../src/lib/scan';
import { breakPacks } from '../src/lib/pack';

function sku(partial: Partial<Sku> & Pick<Sku, 'skuCode'>): Sku {
  return {
    id: partial.skuCode,
    barcode: null,
    reorderPoint: 0,
    unit: '瓶',
    name: partial.skuCode,
    extData: {},
    createdAt: '',
    updatedAt: '',
    ...partial,
  };
}

describe('整箱建议和层级条码', () => {
  const levels = [
    { name: '箱', qtyPerLevel: 24 },
    { name: '中包', qtyPerLevel: 6 },
  ];

  it('从大到小拆，拆不出整层时不提示', () => {
    expect(breakPacks(26, '瓶', levels)).toBe('1 箱 + 2 瓶');
    expect(breakPacks(48, '瓶', levels)).toBe('2 箱');
    expect(breakPacks(2, '瓶', levels)).toBeNull();
    expect(breakPacks(24, '瓶', [])).toBeNull();
  });

  it('层级条码排在箱码后面，基本条码仍然优先', () => {
    const cola = sku({
      skuCode: 'COLA',
      barcode: 'BASE',
      packages: [{ unit: '箱', ratio: 24 }],
      packageBarcodes: { 箱: 'BOX' },
      packLevels: [{ name: '箱', qtyPerLevel: 24, barcode: 'LEVEL' }],
    });
    const nut = sku({ skuCode: 'NUT', barcode: 'LEVEL' });
    expect(findScanTarget([cola], 'LEVEL')).toMatchObject({ sku: cola, unit: '箱' });
    expect(findScanTarget([cola], 'BOX')).toMatchObject({ sku: cola, unit: '箱' });
    expect(findScanTarget([nut, cola], 'LEVEL')).toMatchObject({ sku: nut, unit: '' });
    expect(findScanTarget([cola], 'COLA')).toMatchObject({ sku: cola, unit: '' });
  });
});

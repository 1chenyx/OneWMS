import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { OneCore, type PatchOp } from '@one/core';
import {
  PackagingCartonError,
  PackagingDisabledError,
  PackagingLevelError,
  SkuNotFoundError,
  WmsDomain,
} from '../src/index.js';
import { breakPackQty } from '../src/state/pack-break.js';
import { gtinCheckDigit } from '../src/state/gs1-parse.js';

/**
 * module.packaging：在已有包装换算上补尺寸、整箱拆散件和纸箱建议。
 * 不改库存口径，也不关掉原来的包装单位录入。
 */

let core: OneCore;
let ws: ReturnType<WmsDomain['workspace']>;

const GTIN = `0000000000010${gtinCheckDigit('0000000000010')}`;

beforeEach(async () => {
  core = OneCore.open(':memory:');
  ws = WmsDomain.attach(core).workspace('ws-pack');
  await ws.tools.invoke('wms.sku.create', {
    skuCode: 'COLA',
    name: '可乐',
    unit: '瓶',
    barcode: 'BASE-1',
    packages: [
      { unit: '箱', ratio: 24 },
      { unit: '中包', ratio: 6 },
    ],
    packageBarcodes: { 箱: 'BOX-1' },
  });
});

afterEach(() => {
  core.close();
});

function patch(ops: PatchOp[], note: string): void {
  const { proposalId } = ws.profile.propose('user:tester', ops, note);
  ws.profile.confirm(proposalId, 'user:tester');
}

function levelsOf(skuCode: string) {
  const sku = ws.skus.byCode(skuCode)!;
  return ws.packs.ofSku(sku.id).map((level) => ({
    name: level.name,
    qtyPerLevel: level.qtyPerLevel,
    barcode: level.barcode,
    lengthMm: level.lengthMm,
    widthMm: level.widthMm,
    heightMm: level.heightMm,
    weightG: level.weightG,
  }));
}

describe('登记和换算', () => {
  it('按已有换算登记尺寸，换算给出基本单位和整层拆散件', async () => {
    await ws.tools.invoke('wms.packaging.set', {
      skuCode: 'COLA',
      levels: [
        { name: '箱', qtyPerLevel: 24, barcode: 'BOX-1', l: 300, w: 200, h: 100, weight: 8000 },
        { name: '中包', qtyPerLevel: 6, barcode: 'MID-1', l: 120, w: 80, h: 60 },
      ],
    });
    expect(levelsOf('COLA')).toEqual([
      {
        name: '中包',
        qtyPerLevel: 6,
        barcode: 'MID-1',
        lengthMm: 120,
        widthMm: 80,
        heightMm: 60,
        weightG: null,
      },
      {
        name: '箱',
        qtyPerLevel: 24,
        barcode: 'BOX-1',
        lengthMm: 300,
        widthMm: 200,
        heightMm: 100,
        weightG: 8000,
      },
    ]);

    const converted = await ws.tools.invoke('wms.packaging.convert', { skuCode: 'COLA', level: '中包', count: 5 });
    expect(converted).toMatchObject({
      skuCode: 'COLA',
      level: '中包',
      count: 5,
      qtyPerLevel: 6,
      quantity: 30,
      unit: '瓶',
      breakdown: '1 箱 + 1 中包',
    });
    expect(breakPackQty(26, '瓶', [
      { name: '箱', qtyPerLevel: 24 },
      { name: '中包', qtyPerLevel: 6 },
    ]).text).toBe('1 箱 + 2 瓶');

    const resolved = await ws.tools.invoke('wms.sku.resolve', { barcode: 'MID-1' });
    expect(resolved).toMatchObject({ skuCode: 'COLA', package: { unit: '中包', ratio: 6 } });
  });

  it('含量对不上、单位没有、条码冲突，都拒绝', async () => {
    await expect(
      ws.tools.invoke('wms.packaging.set', {
        skuCode: 'COLA',
        levels: [{ name: '箱', qtyPerLevel: 12 }],
      }),
    ).rejects.toThrow('箱 的含量要和包装换算一致');
    await expect(
      ws.tools.invoke('wms.packaging.set', {
        skuCode: 'COLA',
        levels: [{ name: '托', qtyPerLevel: 48 }],
      }),
    ).rejects.toThrow('商品没有包装单位 托');
    await expect(
      ws.tools.invoke('wms.packaging.set', {
        skuCode: 'COLA',
        levels: [
          { name: '箱', qtyPerLevel: 24 },
          { name: '箱', qtyPerLevel: 24 },
        ],
      }),
    ).rejects.toThrow('层级 箱 重复');
    await expect(
      ws.tools.invoke('wms.packaging.set', {
        skuCode: 'COLA',
        levels: [
          { name: '箱', qtyPerLevel: 24, barcode: 'SAME' },
          { name: '中包', qtyPerLevel: 6, barcode: 'SAME' },
        ],
      }),
    ).rejects.toThrow('条码 SAME 重复');
    await expect(
      ws.tools.invoke('wms.packaging.set', {
        skuCode: 'COLA',
        levels: [{ name: '箱', qtyPerLevel: 24, barcode: 'BASE-1' }],
      }),
    ).rejects.toThrow('条码 BASE-1 和 COLA 的条码相同');
    await expect(
      ws.tools.invoke('wms.packaging.set', {
        skuCode: 'COLA',
        levels: [{ name: '箱', qtyPerLevel: 24, l: 10 }],
      }),
    ).rejects.toBeInstanceOf(PackagingLevelError);
    await expect(ws.tools.invoke('wms.packaging.set', { skuCode: 'NOPE', levels: [] })).rejects.toBeInstanceOf(
      SkuNotFoundError,
    );

    await ws.tools.invoke('wms.sku.create', {
      skuCode: 'OTHER',
      name: '其他',
      unit: '个',
      barcode: 'TAKEN',
      packages: [{ unit: '箱', ratio: 10 }],
      packageBarcodes: { 箱: 'OTHER-BOX' },
    });
    await expect(
      ws.tools.invoke('wms.packaging.set', {
        skuCode: 'COLA',
        levels: [{ name: '箱', qtyPerLevel: 24, barcode: 'TAKEN' }],
      }),
    ).rejects.toThrow('条码 TAKEN 和 OTHER 的条码相同');
    await expect(
      ws.tools.invoke('wms.packaging.set', {
        skuCode: 'COLA',
        levels: [{ name: '箱', qtyPerLevel: 24, barcode: 'OTHER-BOX' }],
      }),
    ).rejects.toThrow('条码 OTHER-BOX 和 OTHER 的条码相同');

    await ws.tools.invoke('wms.gs1.bind', { skuCode: 'COLA', gtin: GTIN });
    await expect(
      ws.tools.invoke('wms.packaging.set', {
        skuCode: 'COLA',
        levels: [{ name: '箱', qtyPerLevel: 24, barcode: GTIN }],
      }),
    ).rejects.toThrow(`条码 ${GTIN} 和 COLA 的条码相同`);
  });

  it('换算改了之后旧尺寸还在，但不能再换算；空数组清空，重放留下最后一次', async () => {
    await ws.tools.invoke('wms.packaging.set', {
      skuCode: 'COLA',
      levels: [{ name: '箱', qtyPerLevel: 24, l: 100, w: 80, h: 60, weight: 1000 }],
    });
    await ws.tools.invoke('wms.sku.update', {
      skuCode: 'COLA',
      packages: [{ unit: '箱', ratio: 12 }],
    });
    expect(levelsOf('COLA')[0]).toMatchObject({ name: '箱', qtyPerLevel: 24 });
    await expect(ws.tools.invoke('wms.packaging.convert', { skuCode: 'COLA', level: '箱', count: 1 })).rejects.toThrow(
      '箱 的含量要和包装换算一致',
    );

    await ws.tools.invoke('wms.sku.update', {
      skuCode: 'COLA',
      packages: [
        { unit: '箱', ratio: 24 },
        { unit: '中包', ratio: 6 },
      ],
    });
    await ws.tools.invoke('wms.packaging.set', {
      skuCode: 'COLA',
      levels: [{ name: '箱', qtyPerLevel: 24, l: 200, w: 100, h: 80 }],
    });
    ws.replay();
    expect(levelsOf('COLA')).toEqual([
      {
        name: '箱',
        qtyPerLevel: 24,
        barcode: null,
        lengthMm: 200,
        widthMm: 100,
        heightMm: 80,
        weightG: null,
      },
    ]);
    await expect(ws.tools.invoke('wms.packaging.convert', { skuCode: 'COLA', level: '中包', count: 1 })).rejects.toThrow(
      '商品没登记包装层级 中包',
    );

    await ws.tools.invoke('wms.packaging.set', { skuCode: 'COLA', levels: [] });
    ws.replay();
    expect(levelsOf('COLA')).toEqual([]);
  });

  it('关掉之后四个工具都拒绝，尺寸和原来的箱码都还在', async () => {
    await ws.tools.invoke('wms.packaging.set', {
      skuCode: 'COLA',
      levels: [{ name: '箱', qtyPerLevel: 24, barcode: 'MID-9', l: 10, w: 10, h: 10 }],
    });
    await ws.tools.invoke('wms.packaging.cartons', {
      cartons: [{ code: 'C1', name: '一号箱', l: 400, w: 300, h: 200 }],
    });
    patch([{ op: 'replace', path: '/modules/module.packaging/enabled', value: false }], '关掉多级包装');

    await expect(ws.tools.invoke('wms.packaging.set', { skuCode: 'COLA', levels: [] })).rejects.toBeInstanceOf(
      PackagingDisabledError,
    );
    await expect(ws.tools.invoke('wms.packaging.convert', { skuCode: 'COLA', level: '箱', count: 1 })).rejects.toThrow(
      '多级包装已关闭。单据仍按原来的包装单位录入。已登记的尺寸留在商品上。',
    );
    await expect(ws.tools.invoke('wms.packaging.cartons', { cartons: [] })).rejects.toBeInstanceOf(PackagingDisabledError);
    await expect(ws.tools.invoke('wms.packaging.suggest', { lines: [] })).rejects.toBeInstanceOf(PackagingDisabledError);

    expect(levelsOf('COLA')).toHaveLength(1);
    expect(ws.packs.cartons()).toHaveLength(1);
    expect(ws.skus.byCode('COLA')?.packages).toEqual([
      { unit: '箱', ratio: 24 },
      { unit: '中包', ratio: 6 },
    ]);
    const boxed = await ws.tools.invoke('wms.sku.resolve', { barcode: 'BOX-1' });
    expect(boxed).toMatchObject({ skuCode: 'COLA', package: { unit: '箱', ratio: 24 } });
    await expect(ws.tools.invoke('wms.sku.resolve', { barcode: 'MID-9' })).rejects.toBeInstanceOf(SkuNotFoundError);
  });
});

describe('纸箱', () => {
  it('整体替换，重放留下最后一次', async () => {
    await ws.tools.invoke('wms.packaging.cartons', {
      cartons: [
        { code: 'B', name: '大箱', l: 400, w: 300, h: 200 },
        { code: 'A', name: '小箱', lengthMm: 200, widthMm: 200, heightMm: 200 },
      ],
    });
    expect(ws.packs.cartons().map((carton) => carton.cartonCode)).toEqual(['A', 'B']);
    await ws.tools.invoke('wms.packaging.cartons', { cartons: [{ cartonCode: 'A', name: '改名', l: 210, w: 200, h: 200 }] });
    ws.replay();
    expect(ws.packs.cartons()).toMatchObject([{ cartonCode: 'A', name: '改名', lengthMm: 210 }]);
    await expect(
      ws.tools.invoke('wms.packaging.cartons', {
        cartons: [
          { code: 'A', name: '一', l: 1, w: 1, h: 1 },
          { code: 'A', name: '二', l: 2, w: 2, h: 2 },
        ],
      }),
    ).rejects.toBeInstanceOf(PackagingCartonError);
    await ws.tools.invoke('wms.packaging.cartons', { cartons: [] });
    ws.replay();
    expect(ws.packs.cartons()).toEqual([]);
  });

  it('推荐默认关着；打开后选体积最小且每件都放得进的箱子', async () => {
    expect(await ws.tools.invoke('wms.packaging.suggest', { lines: [{ skuCode: 'COLA', quantity: 24 }] })).toEqual({
      suggested: null,
      reason: '纸箱推荐没打开',
    });

    patch([{ op: 'replace', path: '/modules/module.pack/enabled', value: false }], '关掉打包');
    patch(
      [{ op: 'replace', path: '/modules/module.packaging/settings/suggestCarton', value: true }],
      '打开纸箱推荐',
    );
    expect(await ws.tools.invoke('wms.packaging.suggest', { lines: [{ skuCode: 'COLA', quantity: 24 }] })).toEqual({
      suggested: null,
      reason: '打包没打开，不推荐纸箱',
    });

    patch([{ op: 'replace', path: '/modules/module.pack/enabled', value: true }], '打开打包');
    expect(await ws.tools.invoke('wms.packaging.suggest', { lines: [{ skuCode: 'COLA', quantity: 24 }] })).toEqual({
      suggested: null,
      reason: '还没有纸箱型号',
    });
    await ws.tools.invoke('wms.packaging.cartons', {
      cartons: [{ code: 'M', name: '中箱', l: 300, w: 200, h: 100 }],
    });
    expect(await ws.tools.invoke('wms.packaging.suggest', { lines: [] })).toEqual({
      suggested: null,
      reason: '没有要装的货',
    });

    await ws.tools.invoke('wms.packaging.set', {
      skuCode: 'COLA',
      levels: [{ name: '箱', qtyPerLevel: 24, l: 300, w: 200, h: 100 }],
    });
    expect(await ws.tools.invoke('wms.packaging.suggest', { lines: [{ skuCode: 'COLA', quantity: 26 }] })).toEqual({
      suggested: null,
      reason: 'COLA 有 2 瓶 没有尺寸',
    });

    await ws.tools.invoke('wms.packaging.set', {
      skuCode: 'COLA',
      levels: [{ name: '箱', qtyPerLevel: 24 }],
    });
    expect(await ws.tools.invoke('wms.packaging.suggest', { lines: [{ skuCode: 'COLA', quantity: 24 }] })).toEqual({
      suggested: null,
      reason: 'COLA 没有包装尺寸',
    });

    await ws.tools.invoke('wms.packaging.set', {
      skuCode: 'COLA',
      levels: [{ name: '箱', qtyPerLevel: 24, l: 300, w: 200, h: 100 }],
    });
    await ws.tools.invoke('wms.packaging.cartons', {
      cartons: [
        { code: 'SMALL', name: '小箱', l: 200, w: 200, h: 200 },
        { code: 'BIG', name: '大箱', l: 400, w: 300, h: 200 },
        { code: 'Z', name: '同体积乙', l: 300, w: 100, h: 200 },
        { code: 'A', name: '同体积甲', l: 300, w: 200, h: 100 },
      ],
    });
    expect(await ws.tools.invoke('wms.packaging.suggest', { lines: [{ skuCode: 'COLA', quantity: 24 }] })).toEqual({
      suggested: { cartonCode: 'A', name: '同体积甲', lengthMm: 300, widthMm: 200, heightMm: 100 },
      reason: null,
    });

    await ws.tools.invoke('wms.packaging.cartons', {
      cartons: [{ code: 'SMALL', name: '小箱', l: 200, w: 200, h: 200 }],
    });
    expect(await ws.tools.invoke('wms.packaging.suggest', { lines: [{ skuCode: 'COLA', quantity: 24 }] })).toEqual({
      suggested: null,
      reason: '没有装得下的纸箱',
    });
  });
});

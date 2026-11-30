import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { OneCore, type PatchOp } from '@one/core';
import {
  Gs1BarcodeConflictError,
  Gs1CodeError,
  Gs1DisabledError,
  Gs1ExistsError,
  SkuNotFoundError,
  WmsDomain,
} from '../src/index.js';
import { gtinCheckDigit, parseGs1 } from '../src/state/gs1-parse.js';

/**
 * module.gs1：解析 GS1 码，把 GTIN 登记到商品上。
 * 不改单据状态。没登记的合法商品码是新码，不写事件。
 */

let core: OneCore;
let ws: ReturnType<WmsDomain['workspace']>;

const GTIN = `0000000000010${gtinCheckDigit('0000000000010')}`;
const OTHER = `0000000000020${gtinCheckDigit('0000000000020')}`;
const GS = '\u001d';

beforeEach(async () => {
  core = OneCore.open(':memory:');
  ws = WmsDomain.attach(core).workspace('ws-gs1');
  await ws.tools.invoke('wms.sku.create', { skuCode: 'A-1', name: '螺丝' });
});

afterEach(() => {
  core.close();
});

function patch(ops: PatchOp[], note: string): void {
  const { proposalId } = ws.profile.propose('user:tester', ops, note);
  ws.profile.confirm(proposalId, 'user:tester');
}

describe('解析', () => {
  it('括号码拆出商品、批次、效期和数量', () => {
    const parsed = parseGs1(`(01)${GTIN}(17)251231(10)LOT1(37)2`);
    expect(parsed).toMatchObject({
      ok: true,
      kind: 'gs1',
      gtin: GTIN,
      batchNo: 'LOT1',
      expiry: '2025-12-31',
      count: 2,
      countFromCode: true,
    });
    expect(parsed).not.toHaveProperty('serial');
  });

  it('元素串认分组符，符号标识先剥掉', () => {
    const parsed = parseGs1(`]d201${GTIN}10LOT1${GS}372`);
    expect(parsed).toMatchObject({ ok: true, gtin: GTIN, batchNo: 'LOT1', count: 2, countFromCode: true });
  });

  it('校验位正确的 13 位数字是 GTIN，不对的按普通文本', () => {
    const ean = GTIN.slice(1);
    expect(parseGs1(ean)).toMatchObject({ ok: true, kind: 'gs1', gtin: GTIN, count: 1, countFromCode: false });
    const broken = `${ean.slice(0, -1)}${ean.endsWith('0') ? '1' : '0'}`;
    expect(parseGs1(broken)).toMatchObject({ ok: false, kind: 'plain' });
    expect(parseGs1('A-1')).toMatchObject({ ok: false, kind: 'plain' });
  });

  it('效期不合法、商品码校验位不对，要说明原因', () => {
    expect(parseGs1(`(01)${GTIN}(17)251301`)).toMatchObject({ ok: false, kind: 'invalid', reason: '效期不是合法日期' });
    const bad = `${GTIN.slice(0, -1)}${GTIN.endsWith('0') ? '1' : '0'}`;
    expect(parseGs1(`(01)${bad}`)).toMatchObject({ ok: false, kind: 'invalid', reason: '商品码校验位不对' });
  });

  it('日为 00 时取该月最后一天', () => {
    expect(parseGs1(`(01)${GTIN}(17)250200`)).toMatchObject({ expiry: '2025-02-28' });
  });

  it('白名单没开的位不出现；21 打开后才有序列号', () => {
    expect(parseGs1(`(01)${GTIN}(21)SN1(10)LOT`)).toMatchObject({ batchNo: 'LOT' });
    expect(parseGs1(`(01)${GTIN}(21)SN1(10)LOT`)).not.toHaveProperty('serial');
    expect(parseGs1(`(01)${GTIN}(21)SN1`, ['01', '21'])).toMatchObject({ serial: 'SN1' });
    expect(parseGs1(`(01)${GTIN}(21)SN1`, ['01', '21'])).not.toHaveProperty('batchNo');
    expect(parseGs1(`(01)${GTIN}`, ['10'])).toMatchObject({
      ok: false,
      reason: '商品码不在启用的应用标识符里',
    });
  });
});

describe('登记', () => {
  it('新码不写事件；登记后按每码件数折成基本单位', async () => {
    const before = ws.events.count();
    const fresh = (await ws.tools.invoke('wms.gs1.parse', { barcode: GTIN })) as { fresh: boolean; skuCode?: string };
    expect(fresh).toMatchObject({ ok: true, fresh: true, gtin: GTIN });
    expect(fresh.skuCode).toBeUndefined();
    expect(ws.events.count()).toBe(before);

    await ws.tools.invoke('wms.gs1.bind', { skuCode: 'A-1', gtin: GTIN.slice(1), qtyPerCode: 6 });
    const parsed = await ws.tools.invoke('wms.gs1.parse', {
      barcode: `(01)${GTIN}(10)B1(37)2`,
    });
    expect(parsed).toMatchObject({
      skuCode: 'A-1',
      skuName: '螺丝',
      qtyPerCode: 6,
      quantity: 12,
      unit: '',
      batchNo: 'B1',
      count: 2,
      bound: true,
      fresh: false,
    });
    expect(ws.gtins.ofSku(ws.skus.byCode('A-1')!.id).map((row) => row.gtin)).toEqual([GTIN]);
  });

  it('重复登记、空码、坏码、没有这个商品，都拒绝', async () => {
    await ws.tools.invoke('wms.gs1.bind', { skuCode: 'A-1', gtin: GTIN });
    await expect(ws.tools.invoke('wms.gs1.bind', { skuCode: 'A-1', gtin: GTIN })).rejects.toBeInstanceOf(Gs1ExistsError);
    await expect(ws.tools.invoke('wms.gs1.parse', { barcode: '  ' })).rejects.toBeInstanceOf(Gs1CodeError);
    await expect(ws.tools.invoke('wms.gs1.bind', { skuCode: 'A-1', gtin: '123' })).rejects.toBeInstanceOf(Gs1CodeError);
    await expect(ws.tools.invoke('wms.gs1.bind', { skuCode: 'NOPE', gtin: OTHER })).rejects.toBeInstanceOf(SkuNotFoundError);
    await expect(ws.tools.invoke('wms.gs1.bind', { skuCode: 'A-1', gtin: OTHER, qtyPerCode: 0 })).rejects.toThrow(
      'TOOL_REJECTED',
    );
  });

  it('和别的商品条码相同就拒绝；包装条码能认出箱', async () => {
    const ean = GTIN.slice(1);
    await ws.tools.invoke('wms.sku.create', { skuCode: 'B-2', name: '螺母', barcode: ean });
    await expect(ws.tools.invoke('wms.gs1.bind', { skuCode: 'A-1', gtin: GTIN })).rejects.toBeInstanceOf(
      Gs1BarcodeConflictError,
    );
    const parsed = await ws.tools.invoke('wms.gs1.parse', { barcode: `(01)${GTIN}(37)2` });
    expect(parsed).toMatchObject({ skuCode: 'B-2', unit: '', quantity: 2, qtyPerCode: 1, fresh: false });

    await ws.tools.invoke('wms.sku.create', {
      skuCode: 'BOX',
      name: '箱装',
      unit: '瓶',
      packages: [{ unit: '箱', ratio: 24 }],
      packageBarcodes: { 箱: OTHER.slice(1) },
    });
    const boxed = await ws.tools.invoke('wms.gs1.parse', { barcode: `(01)${OTHER}(37)2` });
    expect(boxed).toMatchObject({ skuCode: 'BOX', unit: '箱', quantity: 2, qtyPerCode: 24 });
  });

  it('关掉之后解析和登记都拒绝，已经登记的码还在', async () => {
    await ws.tools.invoke('wms.gs1.bind', { skuCode: 'A-1', gtin: GTIN, qtyPerCode: 4 });
    patch([{ op: 'replace', path: '/modules/module.gs1/enabled', value: false }], '关掉 GS1');
    await expect(ws.tools.invoke('wms.gs1.parse', { barcode: GTIN })).rejects.toBeInstanceOf(Gs1DisabledError);
    await expect(ws.tools.invoke('wms.gs1.bind', { skuCode: 'A-1', gtin: OTHER })).rejects.toBeInstanceOf(Gs1DisabledError);
    expect(ws.gtins.byGtin(GTIN)?.qtyPerCode).toBe(4);
  });

  it('白名单从设置里读；重放后登记还在', async () => {
    patch(
      [{ op: 'replace', path: '/modules/module.gs1/settings/aiIdentifiers', value: ['01', '21'] }],
      '只解析商品码和序列号',
    );
    const parsed = await ws.tools.invoke('wms.gs1.parse', { barcode: `(01)${GTIN}(21)SN9(10)HIDE` });
    expect(parsed).toMatchObject({ serial: 'SN9', fresh: true });
    expect(parsed).not.toHaveProperty('batchNo');

    await ws.tools.invoke('wms.gs1.bind', { skuCode: 'A-1', gtin: GTIN, qtyPerCode: 3 });
    ws.replay();
    expect(ws.gtins.byGtin(GTIN)).toMatchObject({ qtyPerCode: 3 });
    expect(ws.profile.getSnapshot().modules['module.gs1']?.settings).toMatchObject({
      aiIdentifiers: ['01', '21'],
    });
  });
});

import { describe, expect, it } from 'vitest';
import {
  planTemplate,
  localTemplateGate,
  templateApplyGate,
  templateApplyLabel,
  type TemplateOccupancy,
} from '../src/lib/warehouse-template';

const empty: TemplateOccupancy = { warehouseCodes: [], zoneCodes: [], locationCodes: [] };

const nameOf = (id: string) =>
  ({
    'module.warehouse': '多仓',
    'module.zone': '库区',
    'module.putaway': '上架作业',
    'module.wave': '波次',
    'module.picking': '拣货',
    'module.pack': '打包',
    'module.carrier': '承运商发运',
    'module.qc': '质检',
    'module.review': '复核',
    'core.wms': '仓储基础',
  })[id] ?? id;

function document(modules: Record<string, { enabled: boolean; settings?: Record<string, unknown> }>) {
  return {
    schema: 'one.warehouse-template',
    schemaVersion: 1,
    apply: { modules: 'exact', warehouse: 'create' },
    modules,
    warehouse: {
      warehouseCode: 'EC',
      name: '电商仓',
      zones: [
        { zoneCode: 'RECV', name: '收货区', kind: 'receiving', warehouseCode: 'EC' },
        { zoneCode: 'SHIP', name: '发货区', kind: 'shipping', warehouseCode: 'EC' },
      ],
      locations: [
        { locationCode: 'RECV-01', name: '收货位', zoneCode: 'RECV', warehouseCode: 'EC' },
        { locationCode: 'SHIP-01', name: '发货位', zoneCode: 'SHIP', warehouseCode: 'EC' },
      ],
    },
  };
}

const ecommerceModules = {
  'core.wms': { enabled: true as const },
  'module.warehouse': { enabled: true as const },
  'module.zone': { enabled: true as const, settings: { enabledKinds: ['receiving', 'shipping'] } },
  'module.putaway': { enabled: true as const },
  'module.wave': { enabled: true as const },
  'module.picking': { enabled: true as const },
  'module.pack': { enabled: true as const },
  'module.carrier': { enabled: true as const, settings: { requireCarrierOnShip: true } },
  'module.qc': { enabled: false as const },
};

describe('仓库模板应用', () => {
  it('按模板打开、关掉，并把参数整份写成模板里的', () => {
    const plan = planTemplate({
      document: document(ecommerceModules),
      modules: {
        'core.wms': { enabled: true, settings: { defaultAllocation: 'fifo' } },
        'module.warehouse': { enabled: false },
        'module.zone': { enabled: true, settings: {} },
        'module.putaway': { enabled: true },
        'module.wave': { enabled: false },
        'module.picking': { enabled: true },
        'module.pack': { enabled: false },
        'module.carrier': { enabled: false, settings: { requireCarrierOnShip: false } },
        'module.qc': { enabled: true },
        'module.review': { enabled: true },
      },
      occupied: empty,
      nameOf,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.openNames).toEqual(['承运商发运', '打包', '多仓', '波次']);
    expect(plan.closeNames).toEqual(['质检', '复核']);
    expect(plan.matchedNames).toEqual(['拣货', '上架作业']);
    expect(plan.settingLines).toEqual([
      '仓储基础去掉参数 defaultAllocation',
      '发货时必须登记承运商和运单号',
      '库区分类改为收货区、发货区',
    ]);
    expect(plan.patch.map((op) => `${op.op} ${op.path}`)).toEqual([
      'replace /modules/core.wms/settings',
      'replace /modules/module.carrier/enabled',
      'replace /modules/module.carrier/settings',
      'replace /modules/module.pack/enabled',
      'replace /modules/module.qc/enabled',
      'replace /modules/module.review/enabled',
      'replace /modules/module.warehouse/enabled',
      'replace /modules/module.wave/enabled',
      'replace /modules/module.zone/settings',
    ]);
    const carrier = plan.patch.find((op) => op.path === '/modules/module.carrier/settings');
    expect(carrier?.value).toEqual({ requireCarrierOnShip: true });
    const qc = plan.patch.find((op) => op.path === '/modules/module.qc/enabled');
    expect(qc?.value).toBe(false);
    expect(plan.structure).toBe('create');
    expect(templateApplyLabel(plan)).toBe('应用到本仓');
  });

  it('库区分类已经是模板里的子集时不再写一遍', () => {
    const plan = planTemplate({
      document: document({
        'core.wms': { enabled: true },
        'module.warehouse': { enabled: true },
        'module.zone': { enabled: true, settings: { enabledKinds: ['shipping', 'receiving'] } },
      }),
      modules: {
        'core.wms': { enabled: true },
        'module.warehouse': { enabled: true },
        'module.zone': { enabled: true, settings: { enabledKinds: ['receiving', 'shipping'] } },
      },
      occupied: empty,
      nameOf,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.patch).toEqual([]);
    expect(plan.matchedNames).toEqual(['仓储基础', '多仓', '库区']);
    expect(templateApplyLabel(plan)).toBe('新建这套仓库');
  });

  it('食品模板关掉已经打开的波次', () => {
    const plan = planTemplate({
      document: document({
        'core.wms': { enabled: true },
        'module.warehouse': { enabled: true },
        'module.zone': { enabled: true, settings: { enabledKinds: ['receiving', 'shipping'] } },
        'module.qc': { enabled: true },
        'module.wave': { enabled: false },
      }),
      modules: {
        'core.wms': { enabled: true },
        'module.warehouse': { enabled: true },
        'module.zone': { enabled: true, settings: { enabledKinds: ['receiving', 'shipping'] } },
        'module.qc': { enabled: true },
        'module.wave': { enabled: true },
      },
      occupied: empty,
      nameOf,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.closeNames).toEqual(['波次']);
    expect(plan.patch).toEqual([{ op: 'replace', path: '/modules/module.wave/enabled', value: false }]);
    expect(templateApplyLabel(plan)).toBe('应用到本仓');
  });

  it('编码已经被占用时不新建', () => {
    const plan = planTemplate({
      document: document(ecommerceModules),
      modules: {
        'core.wms': { enabled: true },
        'module.warehouse': { enabled: true },
        'module.zone': { enabled: true, settings: { enabledKinds: ['receiving', 'shipping'] } },
        'module.putaway': { enabled: true },
        'module.wave': { enabled: true },
        'module.picking': { enabled: true },
        'module.pack': { enabled: true },
        'module.carrier': { enabled: true, settings: { requireCarrierOnShip: true } },
        'module.qc': { enabled: false },
      },
      occupied: { warehouseCodes: ['EC'], zoneCodes: ['RECV'], locationCodes: ['SHIP-01'] },
      nameOf,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.structure).toBe('clash');
    expect(plan.clashLines).toEqual(['仓库编码 EC 已经有了', '库区编码 RECV 已经有了', '库位编码 SHIP-01 已经有了']);
    expect(templateApplyLabel(plan)).toBeNull();
  });

  it('工作区没有模板点名的模块时不给补丁', () => {
    const plan = planTemplate({
      document: document({
        'core.wms': { enabled: true },
        'module.warehouse': { enabled: true },
        'module.zone': { enabled: true, settings: { enabledKinds: ['receiving', 'shipping'] } },
        'module.qc': { enabled: true },
      }),
      modules: {
        'core.wms': { enabled: true },
        'module.warehouse': { enabled: true },
        'module.zone': { enabled: true, settings: { enabledKinds: ['receiving', 'shipping'] } },
      },
      occupied: empty,
      nameOf,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.missingNames).toEqual(['质检']);
    expect(plan.patch).toEqual([]);
    expect(templateApplyLabel(plan)).toBeNull();
  });

  it('格式不对就拒绝', () => {
    const plan = planTemplate({
      document: { schema: 'other', schemaVersion: 1 },
      modules: {},
      occupied: empty,
      nameOf,
    });
    expect(plan).toEqual({ ok: false, reason: '这份模板的格式不能用' });
  });

  it('按平台角色拦住应用', () => {
    expect(templateApplyGate(null, false)).toMatch(/工作区/);
    expect(templateApplyGate('viewer', false)).toMatch(/只读/);
    expect(templateApplyGate('clerk', true)).toMatch(/管理员/);
    expect(templateApplyGate('clerk', false)).toBeNull();
    expect(templateApplyGate('admin', true)).toBeNull();
    expect(templateApplyGate('owner', true)).toBeNull();
  });

  it('局域网按本机权限拦住应用', () => {
    expect(
      localTemplateGate({ canConfigure: false, canCreateWarehouse: true, hasPatch: true, hasStructure: true }),
    ).toBe('没有权限改模块');
    expect(
      localTemplateGate({ canConfigure: true, canCreateWarehouse: false, hasPatch: false, hasStructure: true }),
    ).toBe('没有权限新建仓库');
    expect(
      localTemplateGate({ canConfigure: true, canCreateWarehouse: true, hasPatch: true, hasStructure: true }),
    ).toBeNull();
    expect(
      localTemplateGate({ canConfigure: false, canCreateWarehouse: false, hasPatch: false, hasStructure: false }),
    ).toBeNull();
  });
});

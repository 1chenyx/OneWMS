/**
 * 局域网自带的仓库模板，和平台官方目录同一份文档。
 * 平台模式下 /api/templates 由平台代理接走，这里只给没连平台的本机用。
 * 每份模板写明全部已安装模块的开关和参数。应用时按这份整份对齐：
 * 开着的打开，关着的关掉，参数整份写回。模板里没有的模块关掉。
 * 然后按 document.warehouse 新建仓库、库区和库位。不含库存、单据、成员和密钥。
 */

import { installedModuleSettings } from '@one/wms';

export interface OfficialTemplate {
  id: string;
  name: string;
  summary: string;
  version: string;
  document: {
    schema: 'one.warehouse-template';
    schemaVersion: 1;
    apply: { modules: 'exact'; warehouse: 'create' };
    modules: Record<string, { enabled: boolean; settings: Record<string, unknown> }>;
    warehouse: {
      warehouseCode: string;
      name: string;
      zones: Array<{ zoneCode: string; name: string; kind: string; warehouseCode: string }>;
      locations: Array<{ locationCode: string; name: string; zoneCode: string; warehouseCode: string }>;
    };
  };
}

const SHARED_ON = [
  'core.wms',
  'module.asn',
  'module.gs1',
  'module.lpn',
  'module.packaging',
  'module.partial',
  'module.picking',
  'module.price',
  'module.putaway',
  'module.replenish',
  'module.report',
  'module.reservation',
  'module.return',
  'module.reversal',
  'module.scenario',
  'module.serial',
  'module.warehouse',
  'module.zone',
] as const;

export const OFFICIAL_TEMPLATES: readonly OfficialTemplate[] = [
  {
    id: 'ecommerce',
    name: '标准电商仓',
    summary: '快递出库。收货后上架，出库先组波再拣货、打包，发货时登记承运商和运单号。',
    version: '2.0.0',
    document: {
      schema: 'one.warehouse-template',
      schemaVersion: 1,
      apply: { modules: 'exact', warehouse: 'create' },
      modules: buildModules(
        [...SHARED_ON, 'module.carrier', 'module.pack', 'module.wave'],
        {
          'module.carrier': { requireCarrierOnShip: true },
          'module.zone': { enabledKinds: ['receiving', 'storage', 'picking', 'shipping'] },
        },
      ),
      warehouse: {
        warehouseCode: 'EC',
        name: '电商仓',
        zones: [
          zone('RECV', '收货区', 'receiving', 'EC'),
          zone('STOR', '存货区', 'storage', 'EC'),
          zone('PICK', '拣货区', 'picking', 'EC'),
          zone('SHIP', '发货区', 'shipping', 'EC'),
        ],
        locations: [
          location('RECV-01', '收货位', 'RECV', 'EC'),
          location('STOR-A-01', '存货位 A-01', 'STOR', 'EC'),
          location('STOR-A-02', '存货位 A-02', 'STOR', 'EC'),
          location('PICK-A-01', '拣货位 A-01', 'PICK', 'EC'),
          location('PICK-A-02', '拣货位 A-02', 'PICK', 'EC'),
          location('SHIP-01', '发货位', 'SHIP', 'EC'),
        ],
      },
    },
  },
  {
    id: 'food-qc',
    name: '食品质检仓',
    summary: '收货后必须质检。合格再上架，不合格进不良品区。出库只拣货，不组波、不打包。',
    version: '2.0.0',
    document: {
      schema: 'one.warehouse-template',
      schemaVersion: 1,
      apply: { modules: 'exact', warehouse: 'create' },
      modules: buildModules([...SHARED_ON, 'module.qc'], {
        'module.zone': { enabledKinds: ['receiving', 'qc', 'storage', 'picking', 'defective'] },
      }),
      warehouse: {
        warehouseCode: 'FD',
        name: '食品仓',
        zones: [
          zone('RECV', '收货区', 'receiving', 'FD'),
          zone('QC', '质检区', 'qc', 'FD'),
          zone('STOR', '存货区', 'storage', 'FD'),
          zone('PICK', '拣货区', 'picking', 'FD'),
          zone('BAD', '不良品区', 'defective', 'FD'),
        ],
        locations: [
          location('RECV-01', '收货位', 'RECV', 'FD'),
          location('QC-01', '质检位', 'QC', 'FD'),
          location('STOR-A-01', '存货位', 'STOR', 'FD'),
          location('PICK-A-01', '拣货位', 'PICK', 'FD'),
          location('BAD-01', '不良品位', 'BAD', 'FD'),
        ],
      },
    },
  },
];

const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;

export function listTemplates(): Array<{
  id: string;
  name: string;
  summary: string;
  version: string;
  modules: string[];
}> {
  return [...OFFICIAL_TEMPLATES]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((row) => ({
      id: row.id,
      name: row.name,
      summary: row.summary,
      version: row.version,
      modules: Object.entries(row.document.modules)
        .filter(([, spec]) => spec.enabled)
        .map(([id]) => id)
        .sort(),
    }));
}

export function findTemplate(id: string): OfficialTemplate | undefined {
  return OFFICIAL_TEMPLATES.find((row) => row.id === id);
}

function buildModules(
  on: readonly string[],
  overrides: Record<string, Record<string, unknown>>,
): Record<string, { enabled: boolean; settings: Record<string, unknown> }> {
  const baseline = installedModuleSettings();
  const enabled = new Set(on);
  for (const id of enabled) {
    if (!Object.hasOwn(baseline, id)) throw new Error(`模板打开了未安装的模块: ${id}`);
  }
  for (const id of Object.keys(overrides)) {
    if (!Object.hasOwn(baseline, id)) throw new Error(`模板改了未安装模块的参数: ${id}`);
  }
  const modules: Record<string, { enabled: boolean; settings: Record<string, unknown> }> = {};
  for (const id of Object.keys(baseline).sort()) {
    const settings = clone(baseline[id]);
    for (const [key, value] of Object.entries(overrides[id] ?? {})) settings[key] = clone(value);
    modules[id] = { enabled: enabled.has(id), settings };
  }
  return modules;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function zone(zoneCode: string, name: string, kind: string, warehouseCode: string) {
  return { zoneCode, name, kind, warehouseCode };
}

function location(locationCode: string, name: string, zoneCode: string, warehouseCode: string) {
  return { locationCode, name, zoneCode, warehouseCode };
}

function assertOfficialTemplates(templates: readonly OfficialTemplate[] = OFFICIAL_TEMPLATES): void {
  const ids = new Set<string>();
  const baselineIds = Object.keys(installedModuleSettings()).sort();
  for (const template of templates) {
    if (!ID_RE.test(template.id)) throw new Error(`模板 id 不合法: ${template.id}`);
    if (ids.has(template.id)) throw new Error(`模板 id 重复: ${template.id}`);
    ids.add(template.id);
    assertText(template.name, `模板 ${template.id} 的名称`);
    assertText(template.summary, `模板 ${template.id} 的摘要`);
    if (!/^\d+\.\d+\.\d+$/.test(template.version)) throw new Error(`模板 ${template.id} 的版本不是 x.y.z`);
    const document = template.document;
    if (document.schema !== 'one.warehouse-template' || document.schemaVersion !== 1) {
      throw new Error(`模板 ${template.id} 的文档版本不对`);
    }
    if (document.apply.modules !== 'exact' || document.apply.warehouse !== 'create') {
      throw new Error(`模板 ${template.id} 的应用方式不对`);
    }
    const moduleIds = Object.keys(document.modules).sort();
    if (moduleIds.join('\n') !== baselineIds.join('\n')) {
      throw new Error(`模板 ${template.id} 必须写明全部已安装模块`);
    }
    if (document.modules['core.wms']?.enabled !== true) throw new Error(`模板 ${template.id} 必须启用仓储基础`);
    if (document.modules['module.warehouse']?.enabled !== true) throw new Error(`模板 ${template.id} 必须启用多仓`);
    const zoneModule = document.modules['module.zone'];
    if (zoneModule?.enabled !== true) throw new Error(`模板 ${template.id} 必须启用库区`);
    const enabledKinds = zoneModule.settings.enabledKinds;
    if (!Array.isArray(enabledKinds) || enabledKinds.length === 0) {
      throw new Error(`模板 ${template.id} 必须写明启用的库区分类`);
    }
    const kindSet = new Set(enabledKinds.filter((kind): kind is string => typeof kind === 'string'));
    const warehouse = document.warehouse;
    assertCode(warehouse.warehouseCode, `模板 ${template.id} 的仓库编码`);
    assertText(warehouse.name, `模板 ${template.id} 的仓库名称`);
    const zoneCodes = new Set<string>();
    for (const item of warehouse.zones) {
      assertCode(item.zoneCode, `模板 ${template.id} 的库区编码`);
      if (zoneCodes.has(item.zoneCode)) throw new Error(`模板 ${template.id} 的库区编码重复: ${item.zoneCode}`);
      zoneCodes.add(item.zoneCode);
      assertText(item.name, `模板 ${template.id} 的库区名称`);
      if (!kindSet.has(item.kind)) throw new Error(`模板 ${template.id} 的库区 ${item.zoneCode} 分类未启用`);
      if (item.warehouseCode !== warehouse.warehouseCode) {
        throw new Error(`模板 ${template.id} 的库区 ${item.zoneCode} 不属于该仓库`);
      }
    }
    const locationCodes = new Set<string>();
    for (const item of warehouse.locations) {
      assertCode(item.locationCode, `模板 ${template.id} 的库位编码`);
      if (item.locationCode.toUpperCase() === 'DEFAULT') throw new Error(`模板 ${template.id} 不能使用保留库位 DEFAULT`);
      if (locationCodes.has(item.locationCode)) throw new Error(`模板 ${template.id} 的库位编码重复: ${item.locationCode}`);
      locationCodes.add(item.locationCode);
      assertText(item.name, `模板 ${template.id} 的库位名称`);
      if (!zoneCodes.has(item.zoneCode)) throw new Error(`模板 ${template.id} 的库位 ${item.locationCode} 没有对应库区`);
      if (item.warehouseCode !== warehouse.warehouseCode) {
        throw new Error(`模板 ${template.id} 的库位 ${item.locationCode} 不属于该仓库`);
      }
    }
  }
}

function assertText(value: string, label: string): void {
  const text = value.trim();
  if (text.length < 1 || text.length > 80) throw new Error(`${label} 需要 1 到 80 个字`);
}

function assertCode(value: string, label: string): void {
  if (!CODE_RE.test(value)) throw new Error(`${label} 不合法: ${value}`);
}

assertOfficialTemplates();

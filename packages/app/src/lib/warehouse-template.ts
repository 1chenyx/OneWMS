import { isZoneKind, readEnabledZoneKinds, zoneKindLabel } from '@one/wms/zone-kinds';

/**
 * 平台模板目录（GET /api/templates）的应用约定。
 * 模块是 exact：文档写明每个模块的开关和整份参数。应用后与文档一致。
 * 文档里开着的打开，关着的关掉，参数按文档整份写回。文档没写的模块关掉。
 * 仓储基础不能关。仓库是 create：按文档新建一套仓库、库区和库位。编码已经有了就整套不建。
 * 模块变更走 profile.propose，确认之后才建仓库。库区分类必须先落进配置，再建库区。
 */

export interface TemplateSummary {
  id: string;
  name: string;
  summary: string;
  version: string;
  modules: string[];
}

export interface TemplateDetail {
  id: string;
  name: string;
  summary: string;
  version: string;
  document: unknown;
}

export interface TemplatePatch {
  op: 'add' | 'replace';
  path: string;
  value: unknown;
}

export interface TemplateZonePlan {
  zoneCode: string;
  name: string;
  kind: string;
  warehouseCode: string;
}

export interface TemplateLocationPlan {
  locationCode: string;
  name: string;
  zoneCode: string;
  warehouseCode: string;
}

export interface TemplatePlan {
  ok: true;
  patch: TemplatePatch[];
  openNames: string[];
  closeNames: string[];
  matchedNames: string[];
  settingLines: string[];
  /** create = 可以新建；clash = 编码已占用；unknown = 还没读到现有编码 */
  structure: 'create' | 'clash' | 'unknown';
  warehouseName: string;
  warehouseCode: string;
  zones: TemplateZonePlan[];
  locations: TemplateLocationPlan[];
  structureLines: string[];
  clashLines: string[];
  missingNames: string[];
}

export interface TemplateRejected {
  ok: false;
  reason: string;
}

export interface TemplateOccupancy {
  warehouseCodes: readonly string[];
  zoneCodes: readonly string[];
  locationCodes: readonly string[];
}

const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;

export const TEMPLATE_EXACT_LINE = '模板里没有的模块会关掉。';
export const TEMPLATE_CLASH_LINE = '这些编码已经有了，仓库、库区和库位保持不动。';
export const TEMPLATE_UNKNOWN_LINE = '还读不到现有库位，这次不新建仓库。';

export function planTemplate(input: {
  document: unknown;
  modules: Record<string, { enabled?: boolean; settings?: Record<string, unknown> } | undefined>;
  occupied: TemplateOccupancy | null;
  nameOf: (id: string) => string;
}): TemplatePlan | TemplateRejected {
  const parsed = parseDocument(input.document);
  if (!parsed.ok) return parsed;

  const missing: string[] = [];
  const patch: TemplatePatch[] = [];
  const openNames: string[] = [];
  const closeNames: string[] = [];
  const matchedNames: string[] = [];
  const settingLines: string[] = [];
  const listed = new Set(Object.keys(parsed.modules));
  const ids = [...new Set([...listed, ...Object.keys(input.modules)])].sort();

  for (const id of ids) {
    if (id === 'core.wms' && !listed.has(id)) continue;
    const current = input.modules[id];
    const spec = parsed.modules[id];
    if (!spec) {
      if (current?.enabled === true) {
        patch.push({ op: 'replace', path: modulePath(id, 'enabled'), value: false });
        closeNames.push(input.nameOf(id));
      }
      continue;
    }
    if (!current) {
      if (spec.enabled) missing.push(input.nameOf(id));
      continue;
    }
    const name = input.nameOf(id);
    const settings = spec.settings ?? {};
    const currentSettings = settingsObject(current.settings);
    const settingOps = settingPatches(id, current, settings);
    if (current.enabled !== spec.enabled) {
      patch.push({ op: 'replace', path: modulePath(id, 'enabled'), value: spec.enabled });
      if (spec.enabled) openNames.push(name);
      else closeNames.push(name);
    }
    if (settingOps.length === 0 && current.enabled === spec.enabled) matchedNames.push(name);
    patch.push(...settingOps);
    settingLines.push(...settingDiffLines(name, id, currentSettings, settings));
  }

  const structureLines = [
    `仓库 ${parsed.warehouse.name}（${parsed.warehouse.warehouseCode}）`,
    `库区 ${parsed.warehouse.zones.map((zone) => `${zone.name} ${zone.zoneCode}`).join('、')}`,
    `库位 ${parsed.warehouse.locations.map((location) => location.locationCode).join('、')}`,
  ];

  if (missing.length > 0) {
    return {
      ok: true,
      patch: [],
      openNames: [],
      closeNames: [],
      matchedNames: [],
      settingLines: [],
      structure: 'unknown',
      warehouseName: parsed.warehouse.name,
      warehouseCode: parsed.warehouse.warehouseCode,
      zones: parsed.warehouse.zones,
      locations: parsed.warehouse.locations,
      structureLines,
      clashLines: [],
      missingNames: missing,
    };
  }

  if (!input.occupied) {
    return {
      ok: true,
      patch,
      openNames,
      closeNames,
      matchedNames,
      settingLines,
      structure: 'unknown',
      warehouseName: parsed.warehouse.name,
      warehouseCode: parsed.warehouse.warehouseCode,
      zones: parsed.warehouse.zones,
      locations: parsed.warehouse.locations,
      structureLines,
      clashLines: [],
      missingNames: [],
    };
  }

  const clashLines = clashes(parsed.warehouse, input.occupied);
  return {
    ok: true,
    patch,
    openNames,
    closeNames,
    matchedNames,
    settingLines,
    structure: clashLines.length > 0 ? 'clash' : 'create',
    warehouseName: parsed.warehouse.name,
    warehouseCode: parsed.warehouse.warehouseCode,
    zones: parsed.warehouse.zones,
    locations: parsed.warehouse.locations,
    structureLines,
    clashLines,
    missingNames: [],
  };
}

export function templateApplyLabel(plan: TemplatePlan): '应用到本仓' | '对齐配置' | '新建这套仓库' | null {
  if (plan.missingNames.length > 0) return null;
  const modules = plan.patch.length > 0;
  const structure = plan.structure === 'create';
  if (modules && structure) return '应用到本仓';
  if (modules) return '对齐配置';
  if (structure) return '新建这套仓库';
  return null;
}

/** 平台角色。作业员可以建仓库，但不能改模块。只读只能看。 */
export function templateApplyGate(role: string | null, hasPatch: boolean): string | null {
  if (role === null) return '请选择工作区后再应用';
  if (role === 'viewer') return '只读账号只能查看模板';
  if (role === 'clerk' && hasPatch) return '作业员不能改模块，请让管理员来应用';
  return null;
}

/** 局域网权限。rbac 停用时两项都放行。改模块要能提议，也要能确认。 */
export function localTemplateGate(input: {
  canConfigure: boolean;
  canCreateWarehouse: boolean;
  hasPatch: boolean;
  hasStructure: boolean;
}): string | null {
  if (input.hasPatch && !input.canConfigure) return '没有权限改模块';
  if (input.hasStructure && !input.canCreateWarehouse) return '没有权限新建仓库';
  return null;
}

export function templateConfirmText(templateName: string, plan: TemplatePlan, createsWarehouse: boolean): string {
  const open = plan.openNames.length > 0 ? `打开${plan.openNames.join('、')}。` : '';
  const close = plan.closeNames.length > 0 ? `关掉${plan.closeNames.join('、')}。` : '';
  const settings = plan.settingLines.length > 0 ? `${plan.settingLines.join('。')}。` : '';
  const warehouse = createsWarehouse ? `生效后新建仓库${plan.warehouseName}（${plan.warehouseCode}）。` : '';
  return `按「${templateName}」把配置改成和模板一样。${open}${close}${settings}${TEMPLATE_EXACT_LINE}确认后才写入。${warehouse}`;
}

interface ParsedDocument {
  ok: true;
  modules: Record<string, { enabled: boolean; settings?: Record<string, unknown> }>;
  warehouse: {
    warehouseCode: string;
    name: string;
    zones: TemplateZonePlan[];
    locations: TemplateLocationPlan[];
  };
}

function parseDocument(document: unknown): ParsedDocument | TemplateRejected {
  if (!document || typeof document !== 'object') return { ok: false, reason: '模板正文不是一份文档' };
  const body = document as Record<string, unknown>;
  if (body.schema !== 'one.warehouse-template' || body.schemaVersion !== 1) {
    return { ok: false, reason: '这份模板的格式不能用' };
  }
  const apply = body.apply;
  if (!apply || typeof apply !== 'object') return { ok: false, reason: '这份模板没有写明怎么应用' };
  const mode = apply as Record<string, unknown>;
  if (mode.modules !== 'exact' || mode.warehouse !== 'create') {
    return { ok: false, reason: '这份模板的应用方式和现在的客户端不一致' };
  }
  const modules = parseModules(body.modules);
  if (!modules.ok) return modules;
  if (modules.modules['core.wms']?.enabled !== true) return { ok: false, reason: '模板必须启用仓储基础' };
  if (modules.modules['module.warehouse']?.enabled !== true) return { ok: false, reason: '模板必须启用多仓' };
  if (modules.modules['module.zone']?.enabled !== true) return { ok: false, reason: '模板必须启用库区' };
  const warehouse = parseWarehouse(body.warehouse, modules.modules['module.zone']?.settings);
  if (!warehouse.ok) return warehouse;
  return { ok: true, modules: modules.modules, warehouse: warehouse.warehouse };
}

function parseModules(
  raw: unknown,
): { ok: true; modules: Record<string, { enabled: boolean; settings?: Record<string, unknown> }> } | TemplateRejected {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: '模板没有写模块' };
  const modules: Record<string, { enabled: boolean; settings?: Record<string, unknown> }> = {};
  for (const [id, value] of Object.entries(raw)) {
    if (!id.startsWith('module.') && !id.startsWith('core.')) return { ok: false, reason: `模块 ${id} 不能写进模板` };
    if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, reason: `模块 ${id} 的配置不对` };
    const config = value as Record<string, unknown>;
    if (typeof config.enabled !== 'boolean') return { ok: false, reason: `模块 ${id} 必须写明开或关` };
    if (config.settings === undefined) {
      modules[id] = { enabled: config.enabled };
      continue;
    }
    if (!config.settings || typeof config.settings !== 'object' || Array.isArray(config.settings)) {
      return { ok: false, reason: `模块 ${id} 的参数不对` };
    }
    modules[id] = { enabled: config.enabled, settings: config.settings as Record<string, unknown> };
  }
  return { ok: true, modules };
}

function parseWarehouse(
  raw: unknown,
  zoneSettings: Record<string, unknown> | undefined,
):
  | {
      ok: true;
      warehouse: ParsedDocument['warehouse'];
    }
  | TemplateRejected {
  if (!raw || typeof raw !== 'object') return { ok: false, reason: '模板没有写仓库' };
  const body = raw as Record<string, unknown>;
  const warehouseCode = codeOf(body.warehouseCode, '仓库编码');
  if (!warehouseCode.ok) return warehouseCode;
  const name = textOf(body.name, '仓库名称');
  if (!name.ok) return name;
  if (!Array.isArray(body.zones) || body.zones.length === 0) return { ok: false, reason: '模板没有写库区' };
  if (!Array.isArray(body.locations) || body.locations.length === 0) return { ok: false, reason: '模板没有写库位' };
  const kinds = enabledKinds(zoneSettings);
  if (!kinds.ok) return kinds;
  const zones: TemplateZonePlan[] = [];
  const zoneCodes = new Set<string>();
  for (const item of body.zones) {
    const zone = parseZone(item, warehouseCode.value, kinds.kinds);
    if (!zone.ok) return zone;
    if (zoneCodes.has(zone.zone.zoneCode)) return { ok: false, reason: `库区编码重复: ${zone.zone.zoneCode}` };
    zoneCodes.add(zone.zone.zoneCode);
    zones.push(zone.zone);
  }
  const locations: TemplateLocationPlan[] = [];
  const locationCodes = new Set<string>();
  for (const item of body.locations) {
    const location = parseLocation(item, warehouseCode.value, zoneCodes);
    if (!location.ok) return location;
    if (locationCodes.has(location.location.locationCode)) {
      return { ok: false, reason: `库位编码重复: ${location.location.locationCode}` };
    }
    locationCodes.add(location.location.locationCode);
    locations.push(location.location);
  }
  return { ok: true, warehouse: { warehouseCode: warehouseCode.value, name: name.value, zones, locations } };
}

function enabledKinds(settings: Record<string, unknown> | undefined): { ok: true; kinds: Set<string> } | TemplateRejected {
  const raw = settings?.enabledKinds;
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, reason: '模板必须写明启用的库区分类' };
  const kinds = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string' || !isZoneKind(item)) return { ok: false, reason: '模板里的库区分类不能用' };
    kinds.add(item);
  }
  return { ok: true, kinds };
}

function parseZone(
  raw: unknown,
  warehouseCode: string,
  kinds: Set<string>,
): { ok: true; zone: TemplateZonePlan } | TemplateRejected {
  if (!raw || typeof raw !== 'object') return { ok: false, reason: '库区配置不对' };
  const body = raw as Record<string, unknown>;
  const zoneCode = codeOf(body.zoneCode, '库区编码');
  if (!zoneCode.ok) return zoneCode;
  const name = textOf(body.name, '库区名称');
  if (!name.ok) return name;
  const kind = typeof body.kind === 'string' ? body.kind.trim() : '';
  if (!isZoneKind(kind) || !kinds.has(kind)) return { ok: false, reason: `库区 ${zoneCode.value} 的分类未启用` };
  if (body.warehouseCode !== warehouseCode) return { ok: false, reason: `库区 ${zoneCode.value} 不属于该仓库` };
  return { ok: true, zone: { zoneCode: zoneCode.value, name: name.value, kind, warehouseCode } };
}

function parseLocation(
  raw: unknown,
  warehouseCode: string,
  zoneCodes: Set<string>,
): { ok: true; location: TemplateLocationPlan } | TemplateRejected {
  if (!raw || typeof raw !== 'object') return { ok: false, reason: '库位配置不对' };
  const body = raw as Record<string, unknown>;
  const locationCode = codeOf(body.locationCode, '库位编码');
  if (!locationCode.ok) return locationCode;
  if (locationCode.value.toUpperCase() === 'DEFAULT') return { ok: false, reason: '模板不能使用保留库位 DEFAULT' };
  const name = textOf(body.name, '库位名称');
  if (!name.ok) return name;
  const zoneCode = typeof body.zoneCode === 'string' ? body.zoneCode.trim() : '';
  if (!zoneCodes.has(zoneCode)) return { ok: false, reason: `库位 ${locationCode.value} 没有对应库区` };
  if (body.warehouseCode !== warehouseCode) return { ok: false, reason: `库位 ${locationCode.value} 不属于该仓库` };
  return { ok: true, location: { locationCode: locationCode.value, name: name.value, zoneCode, warehouseCode } };
}

function codeOf(raw: unknown, label: string): { ok: true; value: string } | TemplateRejected {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!CODE_RE.test(value)) return { ok: false, reason: `${label}不合法` };
  return { ok: true, value };
}

function textOf(raw: unknown, label: string): { ok: true; value: string } | TemplateRejected {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (value.length < 1 || value.length > 80) return { ok: false, reason: `${label}需要 1 到 80 个字` };
  return { ok: true, value };
}

function settingsObject(settings: Record<string, unknown> | undefined): Record<string, unknown> | null {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return null;
  return settings;
}

function settingPatches(
  moduleId: string,
  currentModule: { settings?: Record<string, unknown> },
  next: Record<string, unknown>,
): TemplatePatch[] {
  const current = settingsObject(currentModule.settings);
  if (settingsEqual(moduleId, current, next)) return [];
  return [
    {
      op: currentModule.settings === undefined ? 'add' : 'replace',
      path: modulePath(moduleId, 'settings'),
      value: next,
    },
  ];
}

function settingDiffLines(
  moduleName: string,
  moduleId: string,
  current: Record<string, unknown> | null,
  next: Record<string, unknown>,
): string[] {
  const cur = current ?? {};
  const lines: string[] = [];
  const keys = [...new Set([...Object.keys(cur), ...Object.keys(next)])].sort();
  for (const key of keys) {
    const hasNext = Object.hasOwn(next, key);
    if (!settingChanges(moduleId, key, current, hasNext ? next[key] : undefined)) continue;
    if (!hasNext) {
      lines.push(`${moduleName}去掉参数 ${key}`);
      continue;
    }
    lines.push(settingLine(moduleName, moduleId, key, next[key]));
  }
  return lines;
}

function settingsEqual(moduleId: string, current: Record<string, unknown> | null, next: Record<string, unknown>): boolean {
  const cur = current ?? {};
  const keys = new Set([...Object.keys(cur), ...Object.keys(next)]);
  for (const key of keys) {
    if (settingChanges(moduleId, key, current, Object.hasOwn(next, key) ? next[key] : undefined)) return false;
  }
  return true;
}

function settingChanges(
  moduleId: string,
  key: string,
  current: Record<string, unknown> | null,
  next: unknown,
): boolean {
  if (moduleId === 'module.zone' && key === 'enabledKinds') {
    // 键还不存在时，八种分类都算启用。模板列出的子集和这个缺省不一样，就要写入。
    const before = readEnabledZoneKinds(current && Object.hasOwn(current, key) ? current[key] : undefined);
    return before.join('\n') !== readEnabledZoneKinds(next).join('\n');
  }
  if (!current || !Object.hasOwn(current, key)) return true;
  return !sameJson(current[key], next);
}

function settingLine(moduleName: string, moduleId: string, key: string, value: unknown): string {
  if (moduleId === 'module.zone' && key === 'enabledKinds' && Array.isArray(value)) {
    const labels = value.map((item) => (typeof item === 'string' ? zoneKindLabel(item) : String(item)));
    return `库区分类改为${labels.join('、')}`;
  }
  if (moduleId === 'module.carrier' && key === 'requireCarrierOnShip') {
    return value === true ? '发货时必须登记承运商和运单号' : '发货时可以后补承运商和运单号';
  }
  return `${moduleName}的参数 ${key} 改为 ${shown(value)}`;
}

function shown(value: unknown): string {
  if (typeof value === 'boolean') return value ? '开' : '关';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  return JSON.stringify(value);
}

function clashes(warehouse: ParsedDocument['warehouse'], occupied: TemplateOccupancy): string[] {
  const lines: string[] = [];
  const warehouses = new Set(occupied.warehouseCodes);
  const zones = new Set(occupied.zoneCodes);
  const locations = new Set(occupied.locationCodes);
  if (warehouses.has(warehouse.warehouseCode)) lines.push(`仓库编码 ${warehouse.warehouseCode} 已经有了`);
  for (const zone of warehouse.zones) {
    if (zones.has(zone.zoneCode)) lines.push(`库区编码 ${zone.zoneCode} 已经有了`);
  }
  for (const location of warehouse.locations) {
    if (locations.has(location.locationCode)) lines.push(`库位编码 ${location.locationCode} 已经有了`);
  }
  return lines;
}

function modulePath(id: string, ...rest: string[]): string {
  return `/${['modules', id, ...rest].map(escapePointer).join('/')}`;
}

function escapePointer(segment: string): string {
  return segment.replace(/~/g, '~0').replace(/\//g, '~1');
}

function sameJson(left: unknown, right: unknown): boolean {
  return stable(left) === stable(right);
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stable(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

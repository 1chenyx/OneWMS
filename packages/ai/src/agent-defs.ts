import type { ModuleManifest } from '@one/core';
import type { WmsWorkspace } from '@one/wms';

/**
 * Agent 定义契约（M16：AI 助手多实例化——「使用 AI」与「配置 AI」分离）。
 *
 * 真相源分治：定义存 Profile 配置层（core.ai 模块 settings.agents，慢通道可写：
 * propose → confirm），读取方窄化 + 兜底（脏面防御，与 readWmsSettings 同模式）——
 * 未配置 / 清空 / 全部非法 → 回退内置四件套（general / readonly / config / integration），
 * 零种子事件，符合「未配置 = 缺省」惯例。
 *
 * 权限语义：
 *  - general：全量工具 − profile.propose − 对接写（业务读写，不能改配置，也不能改对接）；
 *  - readonly：仅 permission='read' 的工具；
 *  - config：read 全量 + profile.propose（能提议仓库配置，无业务写，不能改对接）；
 *  - integration：对接需要的查询 + 编码对照 + integration.propose（只起草对接，不改别的配置）。
 * 「改配置」和「改对接」是两件高权限的事，助手和角色授权都分开。
 *
 * 这四名若仍按上面的策略授权（没有 toolGrant='custom'，清单里也没有策略之外的工具），
 * 读取时按当前工具总线重算。后加的波次、调拨、报损、报表等会自动补上。
 * 人设和说明若还是内置原文，一并换成现在的说法。管理页改过授权后写上
 * toolGrant='custom'，之后以保存的清单为准。
 *
 * 旧清单里还没有系统对接助手时，只要助手清单版本低于 AGENT_CATALOG_REVISION，
 * 读取时补上它。管理页保存会把版本写成当前值，之后以保存的清单为准。
 */

/** core.ai 模块 id（settings.agents 的落点；区别于审计 actor 前缀 'ai:{id}'） */
export const AI_MODULE_ID = 'core.ai';

/** 声明式实体在总线上的五个工具。卸载不摘总线，可见性在这里收。 */
const DYN_TOOL_VERBS = ['list', 'get', 'create', 'update', 'delete'] as const;

/**
 * 助手能看见的工具。总线照旧留着（卸载不能 unregister，多工作区会互相误伤）。
 * 模块已安装且启用时，它声明的工具可见；停用、未安装，或卸载后留在总线上的 dyn.* 工具不可见。
 * 不归任何模块声明的工具（配置、记忆、对接提议）保持可见。
 */
export function toolsVisibleToAgent<T extends { id: string }>(
  tools: readonly T[],
  modules: readonly { id: string; enabled: boolean; manifest?: ModuleManifest }[],
  manifests: readonly ModuleManifest[],
): T[] {
  const enabled = new Set(modules.filter((mod) => mod.enabled).map((mod) => mod.id));
  const allowed = new Set<string>();
  const blocked = new Set<string>();
  const byId = new Map<string, ModuleManifest>();
  for (const manifest of manifests) byId.set(manifest.id, manifest);
  for (const mod of modules) {
    if (mod.manifest) byId.set(mod.id, mod.manifest);
  }
  for (const [id, manifest] of byId) {
    const bucket = enabled.has(id) ? allowed : blocked;
    for (const tool of manifest.tools ?? []) bucket.add(tool.id);
    for (const record of manifest.records ?? []) {
      if (!record.id.startsWith('dyn.')) continue;
      for (const verb of DYN_TOOL_VERBS) bucket.add(`${record.id}.${verb}`);
    }
  }
  return tools.filter((tool) => {
    if (allowed.has(tool.id)) return true;
    if (blocked.has(tool.id)) return false;
    if (tool.id.startsWith('dyn.')) return false;
    return true;
  });
}

/** 当前工作区里，助手和管理页可以看见的工具。 */
export function agentToolCatalog(ws: WmsWorkspace) {
  return toolsVisibleToAgent(ws.tools.list(), ws.modules.listInstalled(), ws.modules.effectiveManifests());
}

/** 管理页保存助手清单时写下的版本。低于它的旧清单会补上当时还没有的内置助手。 */
export const AGENT_CATALOG_REVISION = 2;

/** 对接写工具：不进通用助手，也不进配置助手。 */
const INTEGRATION_ACTOR_TOOLS = new Set(['integration.propose', 'integration.code.bind', 'integration.code.unbind']);

/** 系统对接助手能看的查询组。和助手管理页的分组同一条规则。 */
const INTEGRATION_READ_GROUPS = new Set(['profile', 'integration', 'sku', 'partner', 'warehouse', 'location']);

function agentGroup(toolId: string): string {
  const parts = toolId.split('.');
  const raw = parts[0] === 'wms' && parts.length >= 2 && parts[1] ? parts[1] : parts[0] || toolId;
  return raw === 'ledger' ? 'inventory' : raw;
}

/** 工具元数据最小面（内置助手的装配输入；handler 不可见——AI 上下文安全） */
export interface AgentToolRef {
  id: string;
  permission: 'read' | 'write';
}

export interface AgentDefinition {
  /** 助手 id（稳定标识：chat 请求的 agentId、审计 actor 'ai:{id}'） */
  id: string;
  /** 展示名（前端切换器 / 管理页） */
  name: string;
  /** 一句话职责说明（切换器 / 管理页的辅助文案） */
  description: string;
  /** 人设前缀：置于全局 System Prompt 之前（定制人设，全局纪律不删减） */
  systemPrompt: string;
  /**
   * 工具授权清单（元素取自工具总线 id，装配时过滤总线在场项）。
   * 预留 'agent:<id>' 形态 = 委托给另一 agent 执行（多 AI 协作，v2 生长点）
   * ——v1 装配遇此形态直接抛错（见 createAgentFromDef）。
   */
  tools: string[];
  /** 模型覆盖（如 'qwen3:8b'）：缺省用进程级 AI 配置 */
  model?: string;
  /**
   * 内置助手的授权来源。default：工具随内置策略跟着总线走。
   * custom：用 tools 里保存的清单，后来新增的工具不会自动加进来。
   */
  toolGrant?: 'default' | 'custom';
  /**
   * 谁可以选用这个助手。缺省、缺席或空数组不加限制。
   * 非空时只能是平台四档 viewer、clerk、admin、owner，不接受本机 role.keeper。
   * 平台旗标开启时，viewer / clerk 看不见不含自己的助手；admin / owner 仍看全量。
   * 这不是授权。本机模式（旗标关闭）忽略这份名单。
   */
  allowedRoles?: string[];
}

/** 曾经写进配置、现在仍视为内置原文的说明和人设。换过文案的不在此列。 */
const FACTORY_PERSONA: Record<string, { descriptions: string[]; prompts: string[] }> = {
  general: {
    descriptions: ['查询与出入库操作（默认）', '查询和办理仓库业务（默认）'],
    prompts: [
      '你是通用仓库助手：可以查询库存、管理 SKU 与单据、执行出入库操作。',
      '你是通用仓库助手：可以查询，也可以办理入库、出库、拣货、波次、盘点、调拨、报损、补货、主数据和报表。不能修改系统配置。',
      '你是通用仓库助手：可以查询，也可以办理入库、出库、拣货、波次、盘点、调拨、报损、补货、主数据和报表。不能修改系统配置，也不能改外部系统对接。',
    ],
  },
  readonly: {
    descriptions: ['仅查询，不修改任何数据', '只能查询，不能修改数据'],
    prompts: [
      '你是只读查询助手：只回答关于库存、单据、配置现状的问题，不修改任何数据。',
      '你是只读查询助手：可以查看库存、单据、作业、主数据、报表和配置现状，不修改任何数据。',
    ],
  },
  config: {
    descriptions: [
      '查询 + 起草配置变更提议（由用户确认生效）',
      '查看现状，并起草配置变更（确认后生效）',
      '查看现状，并起草仓库配置（确认后生效）。不管对接',
    ],
    prompts: [
      '你是配置助手：帮助用户查看现状并起草配置变更提议。提议必须由用户亲自确认后才生效。',
      '你是配置助手：可以查看现状并起草配置变更提议。提议必须由用户亲自确认后才生效。不要直接修改库存、单据或其他业务数据。',
      '你是配置助手：可以查看现状并起草仓库配置提议。提议必须由用户亲自确认后才生效。不要直接修改库存、单据或其他业务数据。不要起草对接外部系统的变更，那是系统对接助手的事。',
    ],
  },
  integration: {
    descriptions: ['起草外部系统对接，并维护编码对照（确认后生效）'],
    prompts: [
      '你是系统对接助手：只处理外部系统对接。可以查看货品、往来、仓库、库位和当前配置，可以绑定或解除编码对照，可以用 integration.propose 起草连接器配置。提议必须由用户亲自确认后才生效。不要改字段、流程、编号或其他模块，也不要直接修改库存和单据。',
    ],
  },
};

/**
 * 内置四件套（代码缺省）：工具矩阵按总线现状展开——将来新增工具自动进入
 * general（新业务工具，对接写除外）与 readonly / config（新读工具）。
 * 对接写只进系统对接助手。
 */
export function builtinAgentDefs(toolRefs: readonly AgentToolRef[]): AgentDefinition[] {
  const readIds = toolRefs.filter((t) => t.permission === 'read').map((t) => t.id);
  const configTools = toolRefs.some((t) => t.id === 'profile.propose')
    ? [...readIds, 'profile.propose']
    : readIds;
  const integrationTools: string[] = [];
  const seenIntegration = new Set<string>();
  for (const tool of toolRefs) {
    if (seenIntegration.has(tool.id) || tool.id === 'profile.propose') continue;
    const take =
      INTEGRATION_ACTOR_TOOLS.has(tool.id) ||
      (tool.permission === 'read' && INTEGRATION_READ_GROUPS.has(agentGroup(tool.id)));
    if (!take) continue;
    seenIntegration.add(tool.id);
    integrationTools.push(tool.id);
  }
  return [
    {
      id: 'general',
      name: '通用助手',
      description: '查询和办理仓库业务（默认）',
      systemPrompt:
        '你是通用仓库助手：可以查询，也可以办理入库、出库、拣货、波次、盘点、调拨、报损、补货、主数据和报表。不能修改系统配置，也不能改外部系统对接。',
      tools: toolRefs.filter((t) => t.id !== 'profile.propose' && !INTEGRATION_ACTOR_TOOLS.has(t.id)).map((t) => t.id),
      toolGrant: 'default',
    },
    {
      id: 'readonly',
      name: '只读助手',
      description: '只能查询，不能修改数据',
      systemPrompt: '你是只读查询助手：可以查看库存、单据、作业、主数据、报表和配置现状，不修改任何数据。',
      tools: readIds,
      toolGrant: 'default',
    },
    {
      id: 'config',
      name: '配置助手',
      description: '查看现状，并起草仓库配置（确认后生效）。不管对接',
      systemPrompt:
        '你是配置助手：可以查看现状并起草仓库配置提议。提议必须由用户亲自确认后才生效。不要直接修改库存、单据或其他业务数据。不要起草对接外部系统的变更，那是系统对接助手的事。',
      tools: configTools,
      toolGrant: 'default',
    },
    {
      id: 'integration',
      name: '系统对接助手',
      description: '起草外部系统对接，并维护编码对照（确认后生效）',
      systemPrompt:
        '你是系统对接助手：只处理外部系统对接。可以查看货品、往来、仓库、库位和当前配置，可以绑定或解除编码对照，可以用 integration.propose 起草连接器配置。提议必须由用户亲自确认后才生效。不要改字段、流程、编号或其他模块，也不要直接修改库存和单据。',
      tools: integrationTools,
      toolGrant: 'default',
    },
  ];
}

function isFactoryPersona(saved: AgentDefinition): boolean {
  const factory = FACTORY_PERSONA[saved.id];
  if (!factory) return false;
  return factory.descriptions.includes(saved.description) && factory.prompts.includes(saved.systemPrompt);
}

/**
 * 内置助手仍走内置策略时，用当前总线补齐工具。
 * 授权被改过（toolGrant=custom，或清单里有策略之外的工具，或被清空）则保持原样。
 */
function alignBuiltinTools(saved: AgentDefinition, builtin: AgentDefinition | undefined): AgentDefinition {
  if (!builtin) return saved;
  const allowed = new Set(builtin.tools);
  const follows =
    saved.toolGrant === 'default' ||
    (saved.toolGrant !== 'custom' && saved.tools.length > 0 && saved.tools.every((id) => allowed.has(id)));
  if (!follows) return { ...saved, toolGrant: 'custom' };
  const next: AgentDefinition = { ...saved, tools: [...builtin.tools], toolGrant: 'default' };
  if (isFactoryPersona(saved)) {
    next.description = builtin.description;
    next.systemPrompt = builtin.systemPrompt;
  }
  return next;
}

/** 脏面窄化：settings.agents 的单项 → AgentDefinition（非法项返回 undefined 丢弃） */
function asAgentDef(raw: unknown): AgentDefinition | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id.trim()) return undefined;
  if (typeof r.name !== 'string' || !r.name.trim()) return undefined;
  if (typeof r.systemPrompt !== 'string') return undefined;
  if (!Array.isArray(r.tools) || r.tools.some((t) => typeof t !== 'string')) return undefined;
  return {
    id: r.id,
    name: r.name,
    description: typeof r.description === 'string' ? r.description : '',
    systemPrompt: r.systemPrompt,
    tools: r.tools as string[],
    model: typeof r.model === 'string' && r.model.trim() ? r.model : undefined,
    ...(r.toolGrant === 'default' || r.toolGrant === 'custom' ? { toolGrant: r.toolGrant } : {}),
    ...allowedRolesOf(r.allowedRoles),
  };
}

/** 空数组与缺席一样：不加限制，读出来不带这个字段。非字符串元素视为脏数据，丢掉名单。 */
function allowedRolesOf(raw: unknown): { allowedRoles: string[] } | Record<string, never> {
  if (!Array.isArray(raw) || raw.length === 0 || raw.some((role) => typeof role !== 'string')) return {};
  return { allowedRoles: [...raw] };
}

/**
 * 读助手定义清单：core.ai settings.agents（配置面）→ 内置四件套（缺省面）。
 * 配置了但全部非法 / 清空 = 恢复内置（与「未配置」同归）。重复 id 保留先到者（确定性）。
 * 内置助手若还按内置策略授权，工具按当前总线重算，不沿用早先保存的旧清单。
 * 清单版本低于 AGENT_CATALOG_REVISION 时，缺的系统对接助手会补上。
 */
export function readAgentDefs(ws: WmsWorkspace): AgentDefinition[] {
  const builtins = builtinAgentDefs(agentToolCatalog(ws));
  const settings = ws.profile.getSnapshot().modules[AI_MODULE_ID]?.settings;
  const raw = settings?.agents;
  if (!Array.isArray(raw)) return builtins;

  const defs: AgentDefinition[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const def = asAgentDef(item);
    if (!def || seen.has(def.id)) continue;
    seen.add(def.id);
    defs.push(def);
  }
  if (defs.length === 0) return builtins;
  const byId = new Map(builtins.map((def) => [def.id, def]));
  const aligned = defs.map((def) => alignBuiltinTools(def, byId.get(def.id)));
  return mergeCatalog(aligned, builtins, settings?.agentCatalogRevision);
}

/**
 * 平台旗标关闭时忽略 allowedRoles（本机 role.manager 对不上这四个 id）。
 * 开启且角色是 admin / owner：全量，管理页和他们的聊天都用这份。
 * 其它角色：allowedRoles 非空且不含该角色的助手不出现。
 */
export function agentsVisibleToActor(
  defs: readonly AgentDefinition[],
  actor: { platformTrusted: boolean; role?: string },
): AgentDefinition[] {
  if (!actor.platformTrusted || actor.role === 'admin' || actor.role === 'owner') return [...defs];
  const role = actor.role ?? '';
  return defs.filter((def) => {
    const allowed = def.allowedRoles;
    if (!allowed || allowed.length === 0) return true;
    return allowed.includes(role);
  });
}

/** 旧清单没有系统对接助手时补上。管理页保存过当前版本之后，不再补。 */
function mergeCatalog(
  defs: AgentDefinition[],
  builtins: readonly AgentDefinition[],
  revision: unknown,
): AgentDefinition[] {
  if (typeof revision === 'number' && revision >= AGENT_CATALOG_REVISION) return defs;
  if (defs.some((def) => def.id === 'integration')) return defs;
  const integration = builtins.find((def) => def.id === 'integration');
  return integration ? [...defs, integration] : defs;
}

/**
 * core.ai 模块 manifest（M16）：纯配置载体——不注册工具、不 provide 字段，
 * 只声明 settings.agents 键。default: [] 使 install 种子写入 agents 键
 * （空清单 = 内置兜底），慢通道的 replace 路径永远可用（目标键在场）。
 * 安装时机：server 装配（createAppContext，幂等——同版本零事件）。
 */
export function aiModuleManifest(): ModuleManifest {
  return {
    id: AI_MODULE_ID,
    name: 'AI 助手',
    description:
      'AI 助手定义（多实例）：每个 agent = 人设 + 工具授权 + 可选模型覆盖，前端可切换。' +
      '定义存本模块 settings.agents，改动走配置慢通道（propose → confirm）。',
    version: '0.1.0',
    capabilities: [],
    settings: {
      schema: {
        type: 'object',
        properties: {
          agents: {
            type: 'array',
            description:
              '助手定义清单（整体替换）：每项 { id, name, description, systemPrompt, tools, model?, allowedRoles? }，' +
              'tools 取工具总线 id（GET /api/agents 返回 tools 目录）。清单为空或全部非法时回退内置四件套' +
              '（general / readonly / config / integration）',
            default: [],
          },
          agentCatalogRevision: {
            type: 'integer',
            description:
              '助手清单版本。低于当前版本时，读取会补上当时还没有的内置助手。管理页保存后写成当前版本。',
          },
        },
      },
    },
  };
}

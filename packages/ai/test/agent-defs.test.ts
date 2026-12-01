import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { OneCore, type ModuleManifest } from '@one/core';
import { WmsDomain } from '@one/wms';
import {
  AGENT_CATALOG_REVISION,
  AI_MODULE_ID,
  agentsVisibleToActor,
  aiModuleManifest,
  builtinAgentDefs,
  createAgentFromDef,
  readAgentDefs,
  type AgentDefinition,
  type LlmProvider,
} from '../src/index.js';

/**
 * Agent 定义契约（M16）：内置助手的工具矩阵、readAgentDefs 的
 * 配置面读取 / 脏面窄化 / 内置兜底，以及「定义走慢通道」的完整闭环
 * （install 种子 default:[] 使 replace 路径可用——本套件顺带验证）。
 */

let core: OneCore;
let ws: ReturnType<WmsDomain['workspace']>;

beforeEach(() => {
  core = OneCore.open(':memory:');
  ws = WmsDomain.attach(core).workspace('ws-agent-defs-test');
});

afterEach(() => {
  core.close();
});

describe('builtinAgentDefs：内置助手工具矩阵', () => {
  it('general 去掉配置提议和对接写；readonly 仅 read；config 是 read + propose；integration 只管对接', () => {
    const all = ws.tools.list();
    const readIds = all.filter((t) => t.permission === 'read').map((t) => t.id);
    const integrationWrites = new Set(['integration.propose', 'integration.code.bind', 'integration.code.unbind']);
    const defOf = (id: string) => builtinAgentDefs(all).find((d) => d.id === id)!;

    expect(defOf('general').tools).toEqual(
      all.map((t) => t.id).filter((id) => id !== 'profile.propose' && !integrationWrites.has(id)),
    );
    expect(defOf('readonly').tools).toEqual(readIds);
    expect(defOf('config').tools).toEqual([...readIds, 'profile.propose']);
    expect(defOf('config').tools).not.toContain('integration.propose');
    expect(defOf('config').tools).not.toContain('integration.code.bind');
    expect(defOf('integration').tools).toContain('integration.propose');
    expect(defOf('integration').tools).toContain('integration.code.bind');
    expect(defOf('integration').tools).toContain('profile.module.query');
    expect(defOf('integration').tools).not.toContain('profile.propose');
    expect(defOf('integration').tools).not.toContain('wms.order.create');
    expect(defOf('integration').tools).not.toContain('wms.inventory.adjust');
    // 全部带人设与非空标识（装配的前提）
    for (const d of builtinAgentDefs(all)) {
      expect(d.systemPrompt.trim().length).toBeGreaterThan(0);
      expect(d.name.length).toBeGreaterThan(0);
    }
  });
});

describe('readAgentDefs：配置面 / 兜底', () => {
  it('未装 core.ai（未配置）→ 内置四件套', () => {
    expect(readAgentDefs(ws).map((d) => d.id)).toEqual(['general', 'readonly', 'config', 'integration']);
  });

  it('装 core.ai 后 settings.agents=[]（install 种子 default:[]）→ 仍内置，且 replace 路径可用', async () => {
    ws.modules.install(aiModuleManifest(), { actor: `module:${AI_MODULE_ID}@local` });
    // 种子写入了 agents 键（空清单 = 内置兜底）
    expect(readAgentDefs(ws).map((d) => d.id)).toEqual(['general', 'readonly', 'config', 'integration']);

    // 慢通道整体 replace（键在场——manifest default:[] 的意义所在）
    const custom = [{ id: 'inspector', name: '质检助手', description: '', systemPrompt: '你是质检助手。', tools: ['wms.inventory.expiring'] }];
    // 盖上清单版本：保存后的自定义清单保持原样。没盖章时缺席的系统对接助手会被补上。
    const r = (await ws.tools.invoke(
      'profile.propose',
      {
        patch: [
          { op: 'replace', path: `/modules/${AI_MODULE_ID}/settings/agents`, value: custom },
          { op: 'add', path: `/modules/${AI_MODULE_ID}/settings/agentCatalogRevision`, value: AGENT_CATALOG_REVISION },
        ],
        note: '自定义助手',
      },
      'user:test',
    )) as { proposalId: string };
    ws.profile.confirm(r.proposalId, 'user:test');

    const defs = readAgentDefs(ws);
    expect(defs.map((d) => d.id)).toEqual(['inspector']);
    expect(defs[0].systemPrompt).toBe('你是质检助手。');
    expect(defs[0].tools).toEqual(['wms.inventory.expiring']);
  });

  it('脏面窄化：非法项丢弃 / 重复 id 保留先到 / 全非法回退内置', async () => {
    ws.modules.install(aiModuleManifest(), { actor: `module:${AI_MODULE_ID}@local` });
    const write = async (value: unknown) => {
      const settings = ws.profile.getSnapshot().modules[AI_MODULE_ID]?.settings ?? {};
      const revisionOp = Object.prototype.hasOwnProperty.call(settings, 'agentCatalogRevision') ? 'replace' : 'add';
      const r = (await ws.tools.invoke(
        'profile.propose',
        {
          patch: [
            { op: 'replace', path: `/modules/${AI_MODULE_ID}/settings/agents`, value },
            {
              op: revisionOp,
              path: `/modules/${AI_MODULE_ID}/settings/agentCatalogRevision`,
              value: AGENT_CATALOG_REVISION,
            },
          ],
        },
        'user:test',
      )) as { proposalId: string };
      ws.profile.confirm(r.proposalId, 'user:test');
    };

    // 非法项丢弃（缺 name / tools 非数组 / 非 object），合法项保留
    await write([
      { id: 'ok', name: '合格', description: '', systemPrompt: 'A', tools: [] },
      { id: 'no-name', systemPrompt: 'B', tools: [] },
      { id: 'no-tools', name: 'C', systemPrompt: 'D', tools: 'wms.sku.create' },
      'not-an-object',
    ]);
    expect(readAgentDefs(ws).map((d) => d.id)).toEqual(['ok']);

    // 重复 id：先到者胜
    await write([
      { id: 'dup', name: '第一个', description: '', systemPrompt: 'A', tools: [] },
      { id: 'dup', name: '第二个', description: '', systemPrompt: 'B', tools: [] },
    ]);
    const defs = readAgentDefs(ws);
    expect(defs).toHaveLength(1);
    expect(defs[0].name).toBe('第一个');

    // 清空 / 全非法 → 回退内置（「未配置 = 缺省」的延伸）
    await write([]);
    expect(readAgentDefs(ws).map((d) => d.id)).toEqual(['general', 'readonly', 'config', 'integration']);
    await write([{ bad: true }, 42]);
    expect(readAgentDefs(ws).map((d) => d.id)).toEqual(['general', 'readonly', 'config', 'integration']);
  });

  it('三件套的旧清单是策略子集时，按当前总线补齐，并换上现在的说明', async () => {
    ws.modules.install(aiModuleManifest(), { actor: `module:${AI_MODULE_ID}@local` });
    const builtins = builtinAgentDefs(ws.tools.list());
    const drop = new Set(['wms.wave.query', 'wms.report.catalog', 'wms.transfer.query', 'wms.numbering.preview']);
    const stale = builtins.map((def) => ({
      id: def.id,
      name: def.name,
      description:
        def.id === 'general'
          ? '查询与出入库操作（默认）'
          : def.id === 'readonly'
            ? '仅查询，不修改任何数据'
            : def.id === 'integration'
              ? '起草外部系统对接，并维护编码对照（确认后生效）'
              : '查询 + 起草配置变更提议（由用户确认生效）',
      systemPrompt:
        def.id === 'general'
          ? '你是通用仓库助手：可以查询库存、管理 SKU 与单据、执行出入库操作。'
          : def.id === 'readonly'
            ? '你是只读查询助手：只回答关于库存、单据、配置现状的问题，不修改任何数据。'
            : def.id === 'integration'
              ? '你是系统对接助手：只处理外部系统对接。可以查看货品、往来、仓库、库位和当前配置，可以绑定或解除编码对照，可以用 integration.propose 起草连接器配置。提议必须由用户亲自确认后才生效。不要改字段、流程、编号或其他模块，也不要直接修改库存和单据。'
              : '你是配置助手：帮助用户查看现状并起草配置变更提议。提议必须由用户亲自确认后才生效。',
      tools: def.tools.filter((id) => !drop.has(id)),
    }));
    const proposed = (await ws.tools.invoke(
      'profile.propose',
      { patch: [{ op: 'replace', path: `/modules/${AI_MODULE_ID}/settings/agents`, value: stale }] },
      'user:test',
    )) as { proposalId: string };
    ws.profile.confirm(proposed.proposalId, 'user:test');

    const defs = readAgentDefs(ws);
    expect(defs.map((def) => def.tools)).toEqual(builtins.map((def) => def.tools));
    expect(defs.map((def) => def.description)).toEqual(builtins.map((def) => def.description));
    expect(defs.map((def) => def.systemPrompt)).toEqual(builtins.map((def) => def.systemPrompt));
    expect(defs.every((def) => def.toolGrant === 'default')).toBe(true);
    for (const id of drop) {
      if (!ws.tools.list().some((tool) => tool.id === id)) continue;
      const owner = builtins.find((def) => def.tools.includes(id));
      expect(owner).toBeTruthy();
      expect(defs.find((def) => def.id === owner!.id)!.tools).toContain(id);
    }
  });

  it('改过授权的三件套保持保存的清单，不把后加的工具补回来', async () => {
    ws.modules.install(aiModuleManifest(), { actor: `module:${AI_MODULE_ID}@local` });
    const builtins = builtinAgentDefs(ws.tools.list());
    const general = builtins.find((def) => def.id === 'general')!;
    const readonly = builtins.find((def) => def.id === 'readonly')!;
    const config = builtins.find((def) => def.id === 'config')!;
    const saved = [
      { ...general, tools: ['wms.inventory.query'], toolGrant: 'custom' as const },
      { ...readonly, tools: ['gone.tool', 'wms.inventory.query'], toolGrant: undefined },
      { ...config, tools: [] as string[], toolGrant: undefined },
    ];
    const proposed = (await ws.tools.invoke(
      'profile.propose',
      { patch: [{ op: 'replace', path: `/modules/${AI_MODULE_ID}/settings/agents`, value: saved }] },
      'user:test',
    )) as { proposalId: string };
    ws.profile.confirm(proposed.proposalId, 'user:test');

    const defs = readAgentDefs(ws);
    expect(defs.find((def) => def.id === 'general')!.tools).toEqual(['wms.inventory.query']);
    expect(defs.find((def) => def.id === 'general')!.toolGrant).toBe('custom');
    expect(defs.find((def) => def.id === 'readonly')!.tools).toEqual(['gone.tool', 'wms.inventory.query']);
    expect(defs.find((def) => def.id === 'readonly')!.toolGrant).toBe('custom');
    expect(defs.find((def) => def.id === 'config')!.tools).toEqual([]);
    expect(defs.find((def) => def.id === 'config')!.toolGrant).toBe('custom');
    // 清单还没盖章：缺席的系统对接助手会补上
    expect(defs.some((def) => def.id === 'integration')).toBe(true);
  });

  it('清单版本盖章之后，不再把缺席的系统对接助手补回来', async () => {
    ws.modules.install(aiModuleManifest(), { actor: `module:${AI_MODULE_ID}@local` });
    const builtins = builtinAgentDefs(ws.tools.list());
    const kept = builtins.filter((def) => def.id !== 'integration');
    const proposed = (await ws.tools.invoke(
      'profile.propose',
      {
        patch: [
          { op: 'replace', path: `/modules/${AI_MODULE_ID}/settings/agents`, value: kept },
          { op: 'add', path: `/modules/${AI_MODULE_ID}/settings/agentCatalogRevision`, value: 2 },
        ],
      },
      'user:test',
    )) as { proposalId: string };
    ws.profile.confirm(proposed.proposalId, 'user:test');
    expect(readAgentDefs(ws).map((def) => def.id)).toEqual(['general', 'readonly', 'config']);
  });

  it('allowedRoles 随配置透传，空数组读出来不加限制', async () => {
    ws.modules.install(aiModuleManifest(), { actor: `module:${AI_MODULE_ID}@local` });
    const custom = [
      {
        id: 'secret',
        name: '所有者助手',
        description: '',
        systemPrompt: '只给所有者。',
        tools: ['wms.inventory.query'],
        allowedRoles: ['owner'],
      },
      {
        id: 'open',
        name: '开放',
        description: '',
        systemPrompt: '谁都能用。',
        tools: [] as string[],
        allowedRoles: [] as string[],
      },
    ];
    const proposed = (await ws.tools.invoke(
      'profile.propose',
      {
        patch: [
          { op: 'replace', path: `/modules/${AI_MODULE_ID}/settings/agents`, value: custom },
          { op: 'add', path: `/modules/${AI_MODULE_ID}/settings/agentCatalogRevision`, value: AGENT_CATALOG_REVISION },
        ],
      },
      'user:test',
    )) as { proposalId: string };
    ws.profile.confirm(proposed.proposalId, 'user:test');
    const defs = readAgentDefs(ws);
    expect(defs.map((def) => def.id)).toEqual(['secret', 'open']);
    expect(defs[0]?.allowedRoles).toEqual(['owner']);
    expect(defs[1]?.allowedRoles).toBeUndefined();
  });
});

describe('agentsVisibleToActor', () => {
  const defs: AgentDefinition[] = [
    { id: 'open', name: '开放', description: '', systemPrompt: 's', tools: [] },
    { id: 'blank', name: '空', description: '', systemPrompt: 's', tools: [], allowedRoles: [] },
    { id: 'secret', name: '所有者', description: '', systemPrompt: 's', tools: ['wms.sku.create'], allowedRoles: ['owner'] },
    { id: 'floor', name: '现场', description: '', systemPrompt: 's', tools: ['wms.sku.create'], allowedRoles: ['viewer', 'clerk'] },
  ];

  it('旗标关闭不滤；admin / owner 全量；viewer / clerk 按名单', () => {
    const ids = (platformTrusted: boolean, role: string) =>
      agentsVisibleToActor(defs, { platformTrusted, role }).map((def) => def.id);
    expect(ids(false, 'viewer')).toEqual(['open', 'blank', 'secret', 'floor']);
    expect(ids(true, 'admin')).toEqual(['open', 'blank', 'secret', 'floor']);
    expect(ids(true, 'owner')).toEqual(['open', 'blank', 'secret', 'floor']);
    expect(ids(true, 'viewer')).toEqual(['open', 'blank', 'floor']);
    expect(ids(true, 'clerk')).toEqual(['open', 'blank', 'floor']);
  });
});

describe('卸载后的工具不进助手清单', () => {
  const moduleId = 'vendor.extra';
  const toolId = 'dyn.vendor.extra.qualification.list';
  const manifest: ModuleManifest = {
    id: moduleId,
    name: '供应商扩展档案',
    description: '供应商资质等辅助档案',
    version: '1.0.0',
    capabilities: ['db.read'],
    records: [
      {
        id: 'dyn.vendor.extra.qualification',
        label: '供应商资质',
        fields: [{ key: 'vendor_code', label: '供应商编码', type: 'string' }],
      },
    ],
  };

  function generalTools(): string[] {
    return readAgentDefs(ws).find((def) => def.id === 'general')?.tools ?? [];
  }

  it('停用或卸载后工具留在总线上，助手和管理装配都看不见，重装后回来', async () => {
    ws.modules.install(manifest);
    expect(ws.tools.list().some((tool) => tool.id === toolId)).toBe(true);
    expect(generalTools()).toContain(toolId);

    const disabled = (await ws.tools.invoke(
      'profile.propose',
      {
        patch: [{ op: 'replace', path: `/modules/${moduleId}/enabled`, value: false }],
        note: '停用扩展档案',
      },
      'user:test',
    )) as { proposalId: string };
    ws.profile.confirm(disabled.proposalId, 'user:test');
    expect(ws.tools.list().some((tool) => tool.id === toolId)).toBe(true);
    expect(generalTools()).not.toContain(toolId);

    const enabled = (await ws.tools.invoke(
      'profile.propose',
      {
        patch: [{ op: 'replace', path: `/modules/${moduleId}/enabled`, value: true }],
        note: '重新启用扩展档案',
      },
      'user:test',
    )) as { proposalId: string };
    ws.profile.confirm(enabled.proposalId, 'user:test');
    expect(generalTools()).toContain(toolId);

    ws.modules.uninstall(moduleId);
    expect(ws.tools.list().some((tool) => tool.id === toolId)).toBe(true);
    expect(generalTools()).not.toContain(toolId);
    const agent = createAgentFromDef(ws, { completeTurn: async () => ({ text: '', toolCalls: [] }) } as LlmProvider, {
      id: 'custom',
      name: '自定义',
      description: '',
      systemPrompt: '看档案',
      tools: [toolId, 'wms.sku.resolve'],
    });
    expect(agent.tools.map((tool) => tool.id)).toEqual(['wms.sku.resolve']);

    ws.modules.install(manifest);
    expect(generalTools()).toContain(toolId);
  });
});

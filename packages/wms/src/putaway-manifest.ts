import type { ModuleManifest, PatchOp, ToolDefinition, WorkflowDef } from '@one/core';

/** 进入上架的边。停用模块后这条边不再生效。 */
export const PUTAWAY_ENTRY_WHEN = 'module.putaway.enabled';

/** 收货直接完成。只在上架模块未启用时生效。 */
export const PUTAWAY_BYPASS_WHEN = '!module.putaway.enabled';

/** 工具定义 → manifest 声明（剥离 handler；与 wms-manifest 同款） */
function detachHandler(t: ToolDefinition): Omit<ToolDefinition, 'handler'> {
  const { handler: _handler, ...meta } = t;
  return meta;
}

/**
 * module.putaway —— 入库上架步骤。
 *
 * 向既有 inbound 流程贡献状态与转移（模块不创建流程）：
 *  - states: putaway（已上架，providedBy=module.putaway——卸载时按此摘除）；
 *  - transitions: received→putaway 挂 when: module.putaway.enabled；
 *    putaway→done 无条件，已经上架的单在停用后仍可收尾。
 * 收货落账不变。启用后，已收货不能直接完成，上架用 wms.order.putaway
 * （纯确认或归位）。基础边 received→done 挂 !module.putaway.enabled，
 * 由种子和 inboundPutawayPatch 写上，不在本贡献里重复声明。
 * 工具不进 core.wms 的 tools 数组（双声明冲突）——单独在本 manifest 声明。
 */
export function putawayManifest(toolDefs: ToolDefinition[]): ModuleManifest {
  return {
    id: 'module.putaway',
    name: '上架作业',
    description:
      '入库的上架步骤。启用后，已收货的入库单必须先上架才能完成，上架在上架页做：可以只确认，也可以把货从收货库位移到目标库位。设置里可以打开「必须由系统指定库位」，并按固定库位、合并、空库位、兜底库位的顺序配置规则。停用后，新的入库单收货后直接完成。已经上架的单仍可完成。',
    settings: {
      schema: {
        type: 'object',
        properties: {
          directed: {
            type: 'boolean',
            description:
              '上架必须由系统指定库位。关掉时可以只确认，也可以手填目标库位。打开后每个源桶按规则给出一个库位；手填不一致会被拒绝，不填就按建议搬走。改这一项走 profile.propose，路径 /modules/module.putaway/settings/directed',
            default: false,
          },
          ruleOrder: {
            type: 'string',
            description:
              '规则先后，用逗号、中文逗号或空格隔开。可用 fixed（固定库位）、consolidate（并到已有货）、empty（空库位）、fallback（兜底库位）。不认识的名字会跳过。空着等于 fixed,consolidate,empty,fallback。',
            default: 'fixed,consolidate,empty,fallback',
          },
          fixedEnabled: {
            type: 'boolean',
            description:
              '固定库位。商品上设了上架库位，并且库区允许上架、容量放得下，就上到那里。源库位正好是这个库位时留在原地，不产生移库。',
            default: true,
          },
          consolidateEnabled: {
            type: 'boolean',
            description:
              '合并到已有货。同一商品、同一货主、数量大于 0，且不是收货源、也不是 DEFAULT 的库位。库区允许上架且容量放得下时，优先数量最多的，数量相同再按库位编码。',
            default: true,
          },
          consolidateSameBatch: {
            type: 'boolean',
            description: '合并时是否要求批次相同。关掉则同一商品同一货主可以并到不同批次所在的库位。',
            default: false,
          },
          emptyEnabled: {
            type: 'boolean',
            description: '空库位。找没有任何库存的库位，按库位编码排序。源库位和已经有货的库位跳过。',
            default: true,
          },
          emptyZoneCodes: {
            type: 'string',
            description: '空库位只从这些库区里挑，库区编码用逗号隔开。空着表示任何允许上架的库区。',
            default: '',
          },
          fallbackEnabled: {
            type: 'boolean',
            description: '兜底库位。前面的规则都没有命中时，上到下面指定的库位。库区不允许或容量不够则不算命中。',
            default: false,
          },
          fallbackLocationCode: {
            type: 'string',
            description: '兜底库位编码。fallbackEnabled 打开并且前面的规则都没命中时使用。',
            default: '',
          },
        },
      },
    },
    version: '0.1.0',
    capabilities: ['db.read', 'events.subscribe', 'tools.register'],
    dependencies: { modules: ['core.wms'] },
    aliases: ['上架'],
    tools: toolDefs.map((tool) => detachHandler(tool)),
    workflows: {
      contributes: {
        inbound: {
          states: [{ id: 'putaway', label: '已上架' }],
          transitions: [
            { from: 'received', to: 'putaway', when: PUTAWAY_ENTRY_WHEN },
            { from: 'putaway', to: 'done' },
          ],
        },
      },
    },
  };
}

/**
 * 把老的入库流程补成可开关。
 * 只补一处：received→done 还没有 when 时挂上「上架未启用才走」。
 * 已经改过的边不动。返回 null 表示不用写配置。
 */
export function inboundPutawayPatch(workflow: WorkflowDef): PatchOp[] | null {
  const transitions = workflow.transitions.map((edge) => ({ ...edge }));
  const bypass = transitions.find((edge) => edge.from === 'received' && edge.to === 'done');
  if (!bypass || bypass.when) return null;
  bypass.when = PUTAWAY_BYPASS_WHEN;
  return [{ op: 'replace', path: '/workflows/inbound/transitions', value: transitions }];
}

import type { ModuleManifest, PatchOp, ToolDefinition, WorkflowDef } from '@one/core';
import { extraRecord } from './builtin-records.js';

function detachHandler(tool: ToolDefinition): Omit<ToolDefinition, 'handler'> {
  const { handler: _handler, ...meta } = tool;
  return meta;
}

/** 建单后进入待释放。停用后这条边不再生效。 */
export const RELEASE_ENTRY_WHEN = 'module.release.enabled';

/** 出库扇出：released 的下一跳镜像 created。when 只能写一个模块，跳步由命令侧拦住。 */
const RELEASE_FANOUT_WHEN_PICKING = 'module.picking.enabled';
const RELEASE_FANOUT_WHEN_WAVE = 'module.wave.enabled';
const RELEASE_FANOUT_WHEN_DIRECT = '!module.picking.enabled';

const RELEASE_STATES = [
  { id: 'pending_release', label: '待释放' },
  { id: 'released', label: '已释放' },
] as const;

const RELEASE_EDGES = [
  { from: 'created', to: 'pending_release', when: RELEASE_ENTRY_WHEN, effect: 'none' as const },
  { from: 'pending_release', to: 'released', effect: 'none' as const },
  { from: 'pending_release', to: 'canceled', effect: 'none' as const },
  { from: 'released', to: 'picking', when: RELEASE_FANOUT_WHEN_PICKING, effect: 'check' as const },
  { from: 'released', to: 'waved', when: RELEASE_FANOUT_WHEN_WAVE, effect: 'none' as const },
  { from: 'released', to: 'shipped', when: RELEASE_FANOUT_WHEN_DIRECT },
  { from: 'released', to: 'canceled', effect: 'none' as const },
  { from: 'released', to: 'reviewed', when: 'module.review.enabled', effect: 'none' as const },
  { from: 'released', to: 'packed', when: 'module.pack.enabled', effect: 'none' as const },
  { from: 'released', to: 'loaded', when: 'module.load.enabled', effect: 'none' as const },
];

/**
 * module.release —— 订单释放。
 *
 * 启用后，新建出库单进入待释放。wms.release.run 按可承诺量整单放行到已释放，
 * 然后镜像 created 的下一跳（波次、拣货、复核、打包、装车或直接发货）。
 * when 只能判断一个模块开关，所以 created 直达后面各步的边仍在；
 * 命令侧在释放开着时拒绝从已创建跳过待释放。
 * 放行不写拣货占用。部分释放和定时自动放行还没做：部分释放开着会拒绝执行。
 */
export function releaseManifest(toolDefs: ToolDefinition[]): ModuleManifest {
  return {
    id: 'module.release',
    name: '订单释放',
    description:
      '出库单的可承诺量闸门。启用后，新建出库单进入待释放，不直接可拣。按行算可用量：非排除库位上的实物减去冻结、拣货占用，再减去已经放行但还没拣的数量。整单都够才放到已释放，不够的留在待释放。出库单可以设优先级（1 最先，缺省 5）。放行在释放页点，或调用 wms.release.run。部分释放和定时自动放行还没做，这两项请保持关闭。放行后按既有流程走。停用后，新的出库单跳过待释放；还在待释放的单在下一次执行释放或打开单据清单时直接放到已释放。',
    version: '0.1.0',
    capabilities: ['db.read', 'events.subscribe', 'tools.register'],
    dependencies: { modules: ['core.wms'] },
    aliases: ['释放', 'ATP', '可承诺量'],
    records: [
      extraRecord('order', '单据', [
        {
          key: 'priority',
          label: '优先级',
          description: '订单释放启用时 1-9，数字越小越先放行。缺省 5。不启用释放时不参与排序',
        },
      ]),
    ],
    tools: toolDefs.map(detachHandler),
    workflows: {
      contributes: {
        outbound: {
          states: RELEASE_STATES.map((state) => ({ id: state.id, label: state.label })),
          transitions: RELEASE_EDGES.map((edge) => ({ ...edge })),
        },
      },
    },
    settings: {
      schema: {
        type: 'object',
        properties: {
          autoRelease: {
            type: 'boolean',
            description:
              '是否自动释放。当前没有定时任务，开着也不会自己跑。请在释放页放行，或调用 wms.release.run。改这一项走 profile.propose，路径 /modules/module.release/settings/autoRelease',
            default: false,
          },
          partialRelease: {
            type: 'boolean',
            description:
              '量不够时允不允许部分释放。当前还不能拆行：开着时执行释放会拒绝。请保持关闭，整单够数才放。改这一项走 profile.propose，路径 /modules/module.release/settings/partialRelease',
            default: false,
          },
          excludeLocations: {
            type: 'array',
            items: { type: 'string' },
            description:
              '不参与可承诺量的库位编码（自用、展示、借存）。这些库位上的货不进池子。行上点名了该库位时，只看那一桶够不够。改这一项走 profile.propose，路径 /modules/module.release/settings/excludeLocations',
            default: [],
          },
        },
      },
    },
  };
}

/**
 * 老库补待释放和已释放。新库安装时已经贡献过，这里是空操作。
 * 状态和边都带 providedBy，卸载时一起摘掉。
 */
export function outboundReleasePatch(workflow: WorkflowDef): PatchOp[] | null {
  const ops: PatchOp[] = [];
  for (const state of RELEASE_STATES) {
    if (workflow.states.some((item) => item.id === state.id)) continue;
    ops.push({
      op: 'add',
      path: '/workflows/outbound/states/-',
      value: { id: state.id, label: state.label, providedBy: 'module.release' },
    });
  }
  const missing = RELEASE_EDGES.filter(
    (edge) => !workflow.transitions.some((item) => item.from === edge.from && item.to === edge.to),
  );
  if (missing.length > 0) {
    ops.push({
      op: 'replace',
      path: '/workflows/outbound/transitions',
      value: [
        ...workflow.transitions.map((edge) => ({ ...edge })),
        ...missing.map((edge) => ({ ...edge, providedBy: 'module.release' })),
      ],
    });
  }
  return ops.length > 0 ? ops : null;
}

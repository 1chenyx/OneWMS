import type { ModuleManifest } from '@one/core';

/** 进入分播。停用后这两条进入边不再生效。 */
export const BATCH_ENTRY_WHEN = 'module.batchpick.enabled';

/**
 * module.batchpick —— 分播（播种格口）。
 *
 * 和波次是两条路：波次按库位把数量加总；分播按勾选顺序给每张出库单一个格口，边拣边分。
 * 一张单不能同时在未取消的波次和分播里。
 * 启用后可以手动勾单。自动合批的开关留着，但没有定时任务，开着也不会自己跑。
 * 停用后不能再开新批次。已经分播的单仍可开始拣货或取消。
 */
export function batchpickManifest(): ModuleManifest {
  return {
    id: 'module.batchpick',
    name: '分播',
    description:
      '出库的播种分播。启用后，可以把多张已创建或已释放的出库单收成一个分播批次：按勾选顺序每张单一个格口，不动库存。拣货开着时，在分播页开始分播，整批生成一张拣货单，拣的时候按格口把货分开。一张单不能同时在波次和分播里。自动合批没有定时任务，开着也不会自己跑。停用后不能再开新批次。已经分播的单仍可拣完或取消。',
    version: '0.1.0',
    capabilities: ['db.read', 'events.subscribe'],
    dependencies: { modules: ['core.wms'] },
    aliases: ['分播', '播种', '合批', '簇拣'],
    workflows: {
      contributes: {
        outbound: {
          states: [{ id: 'batched', label: '已分播' }],
          transitions: [
            { from: 'created', to: 'batched', when: BATCH_ENTRY_WHEN, effect: 'none' },
            { from: 'released', to: 'batched', when: BATCH_ENTRY_WHEN, effect: 'none' },
            { from: 'batched', to: 'picking', when: 'module.picking.enabled', effect: 'check' },
            { from: 'batched', to: 'canceled', effect: 'none' },
            { from: 'batched', to: 'shipped', when: '!module.picking.enabled' },
            { from: 'batched', to: 'reviewed', when: 'module.review.enabled', effect: 'none' },
            { from: 'batched', to: 'packed', when: 'module.pack.enabled', effect: 'none' },
            { from: 'batched', to: 'loaded', when: 'module.load.enabled', effect: 'none' },
          ],
        },
      },
    },
    settings: {
      schema: {
        type: 'object',
        properties: {
          autoCreate: {
            type: 'boolean',
            description:
              '是否自动合批。当前没有定时任务，开着也不会自己生成批次。请在分播页勾单。改这一项走 profile.propose，路径 /modules/module.batchpick/settings/autoCreate',
            default: false,
          },
          maxOrders: {
            type: 'integer',
            minimum: 2,
            maximum: 100,
            description: '一个分播批次最多多少张出库单。和格口上限一起生效，取更小的那个。',
            default: 10,
          },
          maxBins: {
            type: 'integer',
            minimum: 2,
            maximum: 60,
            description: '播种车格口数上限。一张出库单占一个格口。',
            default: 12,
          },
        },
      },
    },
  };
}

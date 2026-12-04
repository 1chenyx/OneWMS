import type { ModuleManifest, ToolDefinition } from '@one/core';

function detachHandler(tool: ToolDefinition): Omit<ToolDefinition, 'handler'> {
  const { handler: _handler, ...meta } = tool;
  return meta;
}

/**
 * module.owner —— 多货主。
 *
 * 不新建流程。货主是库存桶的一维：同一商品、库位、批次，不同货主的数量分开记。
 * 默认停用。停用时库存都在未归属，不能传货主编码，和单货主仓库一样。
 */
export function ownerManifest(toolDefs: ToolDefinition[]): ModuleManifest {
  return {
    id: 'module.owner',
    name: '多货主',
    description:
      '同一仓库里按货主分开记账。启用后，入库、出库、调整、移库、冻结、调拨、报损和盘点都要指定在用的货主，库存、占用和冻结按货主隔开，分配和上架合并也只看同一货主。停用后不能再传货主，新的库存记在未归属；已经分开的数量还在原货主名下，重新启用后才能继续动。把未归属划给某个货主用 wms.owner.assign。',
    version: '0.1.0',
    capabilities: ['db.read', 'tools.register'],
    dependencies: { modules: ['core.wms'] },
    aliases: ['货主'],
    records: [
      {
        id: 'owner',
        label: '货主',
        aliases: ['库存货主'],
        note: '货主档案。编码创建后不能改。',
        fields: [
          { key: 'ownerCode', label: '编码', description: '全库唯一' },
          { key: 'name', label: '名称' },
          { key: 'note', label: '备注' },
          { key: 'status', label: '状态', description: 'active 在用，archived 已归档' },
        ],
      },
    ],
    tools: toolDefs.map((tool) => detachHandler(tool)),
  };
}

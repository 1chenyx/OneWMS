import type { ModuleManifest, ToolDefinition } from '@one/core';

function detachHandler(tool: ToolDefinition): Omit<ToolDefinition, 'handler'> {
  const { handler: _handler, ...meta } = tool;
  return meta;
}

/**
 * module.gs1 —— GS1 条码。
 *
 * 不新建流程，不贡献状态。GTIN 记在 wms_sku_gtin，不进商品扩展字段，
 * 避免档案页多出一列 JSON。过期拦截沿用 core.wms 的 blockExpiredOutbound。
 */
export function gs1Manifest(toolDefs: ToolDefinition[]): ModuleManifest {
  return {
    id: 'module.gs1',
    name: 'GS1 条码',
    description:
      '解析 GS1 标准条码。启用后，收货、拣货、盘点扫到 GS1-128 或 GTIN 会拆出商品、批次、效期、数量，操作员只做确认。商品可以登记多个 GTIN，每个码自带件数。扫到没登记的码会提示新码，可以登记到商品上。过期码是否拦截沿用库存基础的过期拦截开关。停用后扫到的码按普通文本处理，已登记的 GTIN 留在商品上。',
    version: '0.1.0',
    capabilities: ['db.read', 'tools.register'],
    dependencies: { modules: ['core.wms'] },
    aliases: ['GS1', 'GTIN'],
    tools: toolDefs.map((tool) => detachHandler(tool)),
    settings: {
      schema: {
        type: 'object',
        properties: {
          aiIdentifiers: {
            type: 'array',
            items: { type: 'string' },
            description:
              '启用哪些 GS1 应用标识符。01 商品码、10 批次、17 效期、37 数量是默认集。21 序列号、30 另一种数量按需加。只影响解析出来的字段，不影响登记。改这一项走 profile.propose，路径 /modules/module.gs1/settings/aiIdentifiers',
            default: ['01', '10', '17', '37'],
          },
        },
      },
    },
  };
}

import type { ModuleManifest, ToolDefinition } from '@one/core';

function detachHandler(tool: ToolDefinition): Omit<ToolDefinition, 'handler'> {
  const { handler: _handler, ...meta } = tool;
  return meta;
}

/**
 * module.packaging —— 多级包装。
 *
 * 不新建流程，不贡献状态。层级记在 wms_sku_pack_level，纸箱记在 wms_carton，
 * 不进商品扩展字段。含量必须和商品上已有的包装换算一致。库存仍按基本单位记。
 */
export function packagingManifest(toolDefs: ToolDefinition[]): ModuleManifest {
  return {
    id: 'module.packaging',
    name: '多级包装',
    description:
      '在已有包装换算上补尺寸和整箱建议。启用后可以给每一层登记条码、长宽高和毛重，拣货按整层加散件提示，打包开着并且打开建议时按尺寸推荐纸箱。单据按包装录入、扫箱码折成件数，仍走原来的包装单位。库存与账目恒以基本单位记。停用后这些提示消失，已登记的尺寸和纸箱留下，单据仍可按原来的包装单位录入。',
    version: '0.1.0',
    capabilities: ['db.read', 'tools.register'],
    dependencies: { modules: ['core.wms'] },
    aliases: ['包装', '箱规'],
    tools: toolDefs.map((tool) => detachHandler(tool)),
    settings: {
      schema: {
        type: 'object',
        properties: {
          suggestCarton: {
            type: 'boolean',
            description:
              '打包开着时是否按商品与包装尺寸推荐纸箱型号（长宽高简单匹配，装不下才提示更大箱）。只给建议，不拦操作。改这一项走 profile.propose，路径 /modules/module.packaging/settings/suggestCarton',
            default: false,
          },
        },
      },
    },
  };
}

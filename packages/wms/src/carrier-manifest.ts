import type { ModuleManifest, ToolDefinition } from '@one/core';
import { extraRecord } from './builtin-records.js';

function detachHandler(t: ToolDefinition): Omit<ToolDefinition, 'handler'> {
  const { handler: _handler, ...meta } = t;
  return meta;
}

/**
 * module.carrier —— 承运商发运。
 *
 * 不新建流程：发货复用既有 shipped。本模块加承运商档案、运单登记与轨迹。
 * 装车页按承运商分车是界面上的软联动，不写进 dependencies。
 * 面单模板仍走集成扩展。工具不进 core.wms 的 tools 数组。
 */
export function carrierManifest(toolDefs: ToolDefinition[]): ModuleManifest {
  return {
    id: 'module.carrier',
    name: '承运商发运',
    description:
      '出库的物流商与运单登记。启用后，可以建承运商档案（快递 / 专线 / 自提），出库单可以登记承运商和运单号（可配发货必填），装车页可以按承运商分车，发货时录入运单号、件数、重量；发货后可以补登轨迹节点（揽收 / 中转 / 签收）形成时间线，平台模式预留接口回传。面单以打印任务占位（收件人 + 运单号），具体模板由对接扩展。停用本模块后出库单不再要求承运商和运单号，发货回到直接确认；历史运单与轨迹保留。',
    version: '0.1.0',
    capabilities: ['db.read', 'tools.register'],
    dependencies: { modules: ['core.wms'] },
    aliases: ['承运商', '物流', '运单'],
    records: [
      {
        id: 'carrier',
        label: '承运商',
        aliases: ['物流商'],
        note: '承运商档案。种类创建后不能改。这些是固定列，不能增删。',
        fields: [
          { key: 'carrierCode', label: '编码', description: '全库唯一' },
          { key: 'name', label: '名称' },
          { key: 'serviceType', label: '服务类型', description: 'express 快递、line 专线、pickup 自提' },
          { key: 'settlement', label: '结算方式', description: '月结 / 票结 / 到付等，仅记录用' },
          { key: 'contact', label: '联系人' },
          { key: 'phone', label: '电话' },
          { key: 'note', label: '备注' },
        ],
      },
      extraRecord('order', '单据', [
        {
          key: 'carrierCode',
          label: '承运商',
          description: '出库单的物流商。承运商发运启用时可登记；发货必填与否看设置',
        },
        { key: 'waybillNo', label: '运单号', description: '承运商给的运单号。发货登记时录入，可后补' },
      ]),
    ],
    tools: toolDefs.map((tool) => detachHandler(tool)),
    settings: {
      schema: {
        type: 'object',
        properties: {
          requireCarrierOnShip: {
            type: 'boolean',
            description:
              '发货登记时承运商与运单号是否必填。开着时缺一项拒绝发货；关着可以后补。只约束本模块的发货登记，不影响既有发货动作。改这一项走 profile.propose，路径 /modules/module.carrier/settings/requireCarrierOnShip',
            default: false,
          },
        },
      },
    },
  };
}

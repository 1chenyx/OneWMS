import type { ModuleManifest } from '@one/core';
import { ORDER_PRICE_FIELD, SKU_PRICE_FIELDS, extraRecord } from './builtin-records.js';

/**
 * module.price —— 标准成本价和售价。
 *
 * 不新建流程，不滚动加权。商品档案记两个价，单据行记成交单价。
 * 金额是数量乘单价的展示，不另记一张财务账。
 * 移动加权、成本调整单仍留在未接线的 module.cost。
 */
export function priceManifest(): ModuleManifest {
  return {
    id: 'module.price',
    name: '价格',
    description:
      '商品的成本价和售价，以及单据上的单价和金额。启用后，商品档案可以填成本价和售价（都按基本单位，可以只填一个）。开入库单时单价默认用成本价，开出库单时默认用售价，行上可以改；退货没另写单价时沿用原单。金额 = 基本单位数量 × 单价，显示到分。库存汇总按成本价显示库存金额。这是标准价，收发不会自动改它。停用后不能再填或改价格，价格列隐藏；已经记下的价格还在。',
    version: '0.1.0',
    capabilities: ['db.read'],
    dependencies: { modules: ['core.wms'] },
    aliases: ['成本', '售价', '单价', '金额'],
    records: [
      extraRecord('sku', '商品', [...SKU_PRICE_FIELDS]),
      extraRecord('order', '单据', [ORDER_PRICE_FIELD]),
    ],
  };
}

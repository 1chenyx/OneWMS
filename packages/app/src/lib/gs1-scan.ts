import { api, ApiError } from '../api/client';
import type { Gs1ParseResult } from '../api/client';

/** 模块关着时返回 null，调用方按原来的条码和编码去对。其它错误照样抛出。 */
export async function readGs1Scan(code: string): Promise<Gs1ParseResult | null> {
  try {
    return await api.gs1Parse({ barcode: code });
  } catch (err) {
    if (err instanceof ApiError && err.code === 'WMS_GS1_DISABLED') return null;
    throw err;
  }
}

/** 码上带了数量，或这个包装一次不是 1 件，才把数量填进实盘或收货。单独一个商品码只用来认货。 */
export function gs1FillsQuantity(parsed: Gs1ParseResult): boolean {
  return parsed.countFromCode === true || (parsed.qtyPerCode ?? 1) !== 1;
}

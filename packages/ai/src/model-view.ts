/**
 * 送给模型的工具结果视图。
 *
 * 会话记录和界面卡片仍是工具返回的全文。这里只决定任务框里的最新结果：
 *  - 空值不进上下文
 *  - 旁边已有业务编码时，内部 id 不进上下文（下一步工具吃的是编码）
 *  - 列表一长，行内的嵌套明细收成个数；完整表格在界面上
 *  - 仍然放不下时按整行丢掉尾部，不把 JSON 从中间切断
 */

/** 超过这么多行，行内的数组不再展开 */
export const MODEL_LIST_DETAIL_ROWS = 8;

const NOTE_COLLAPSE = '行内明细已收成个数。完整表格在界面上。要某一行的明细，用同一工具加上过滤再查。';

const NOTE_TRIM = '上下文只留了前面这些行。界面上有表格。还要后面的行，用同一工具加上过滤或 offset 再查。';

const NOTE_CUT = '结果过长，已截断。需要明细时用同一工具加上过滤再查。';

/** 有业务编码时，模型不需要再看的内部 id */
const ID_WITH_CODE: ReadonlyArray<readonly [string, string]> = [
  ['skuId', 'skuCode'],
  ['locationId', 'locationCode'],
  ['partnerId', 'partnerCode'],
  ['warehouseId', 'warehouseCode'],
  ['orderId', 'orderNo'],
];

interface Slimmed {
  value: unknown;
  collapsed: boolean;
}

/**
 * 把工具结果收成能放进任务框的形状。budget 是 JSON 字符上限。
 * 装不下时返回带 note 的对象，而不是半截 JSON。
 */
export function projectForModel(payload: unknown, budget: number): unknown {
  const slimmed = slim(payload);
  if (slimmed.value === undefined) return { truncated: true, note: NOTE_CUT };
  // 排除 undefined 后，未标注的 let 会被收成 {} | null，接不住后面的 unknown。
  let current: unknown = slimmed.value;
  if (slimmed.collapsed) current = withNote(current, NOTE_COLLAPSE);
  current = fitToBudget(current, budget);
  return current;
}

function slim(value: unknown): Slimmed {
  if (value === null || value === undefined) return { value: undefined, collapsed: false };
  if (typeof value === 'string') return { value: value === '' ? undefined : value, collapsed: false };
  if (typeof value === 'number' || typeof value === 'boolean') return { value, collapsed: false };
  if (Array.isArray(value)) {
    const collapseChildren = value.length > MODEL_LIST_DETAIL_ROWS && value.some(isPlainObject);
    let collapsed = false;
    const items: unknown[] = [];
    for (const item of value) {
      if (collapseChildren && isPlainObject(item)) {
        const row = slimObject(item, true);
        items.push(row.value);
        collapsed = collapsed || row.collapsed;
      } else {
        const next = slim(item);
        if (next.value !== undefined) items.push(next.value);
        collapsed = collapsed || next.collapsed;
      }
    }
    return { value: items, collapsed };
  }
  if (isPlainObject(value)) return slimObject(value, false);
  return { value: undefined, collapsed: false };
}

function slimObject(record: Record<string, unknown>, collapseArrays: boolean): Slimmed {
  const out: Record<string, unknown> = {};
  let collapsed = false;
  for (const [key, val] of Object.entries(record)) {
    if (shouldDropId(key, record)) continue;
    if (val === null || val === undefined || val === '') continue;
    if (collapseArrays && Array.isArray(val)) {
      out[key] = val.length;
      collapsed = true;
      continue;
    }
    const next = slim(val);
    if (next.value !== undefined) out[key] = next.value;
    collapsed = collapsed || next.collapsed;
  }
  return { value: out, collapsed };
}

function shouldDropId(key: string, record: Record<string, unknown>): boolean {
  const pair = ID_WITH_CODE.find(([id]) => id === key);
  if (!pair) return false;
  const code = record[pair[1]];
  return typeof code === 'string' && code.trim() !== '';
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function withNote(value: unknown, note: string): unknown {
  if (Array.isArray(value)) return { rows: value, total: value.length, note };
  if (isPlainObject(value)) {
    if (typeof value.note === 'string') return value;
    return { ...value, note };
  }
  return value;
}

function fitToBudget(value: unknown, budget: number): unknown {
  let current = value;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    if (fits(current, budget)) return current;
    const next = trimOnce(current, budget);
    if (!next) break;
    current = next;
  }
  if (fits(current, budget)) return current;
  return clipStrings(current, budget);
}

/** 把最大的那层数组收成放得下的前缀。没有数组可收时返回 undefined */
function trimOnce(value: unknown, budget: number): unknown | undefined {
  if (Array.isArray(value)) {
    if (value.length === 0) return undefined;
    return longestPrefix(value, budget, (prefix) =>
      prefix.length === value.length
        ? prefix
        : { rows: prefix, shown: prefix.length, omitted: value.length - prefix.length, note: NOTE_TRIM },
    );
  }
  if (!isPlainObject(value)) return undefined;
  let key: string | undefined;
  let items: unknown[] | undefined;
  let size = -1;
  for (const [name, val] of Object.entries(value)) {
    if (!Array.isArray(val) || val.length === 0) continue;
    const next = jsonSize(val);
    if (next > size) {
      size = next;
      key = name;
      items = val;
    }
  }
  if (!key || !items) return undefined;
  const arrayKey = key;
  const full = items;
  return longestPrefix(full, budget, (prefix) => {
    if (prefix.length === full.length) return value;
    return {
      ...value,
      [arrayKey]: prefix,
      shown: prefix.length,
      omitted: full.length - prefix.length,
      note: NOTE_TRIM,
    };
  });
}

function longestPrefix(
  items: unknown[],
  budget: number,
  shell: (prefix: unknown[]) => unknown,
): unknown | undefined {
  let best: unknown | undefined;
  let lo = 0;
  let hi = items.length;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const candidate = shell(items.slice(0, mid));
    if (fits(candidate, budget)) {
      best = candidate;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

function clipStrings(value: unknown, budget: number): unknown {
  let current = value;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    if (fits(current, budget)) return current;
    const target = longestString(current);
    if (!target || target.length < 40) break;
    const keep = Math.max(20, Math.floor(target.length / 2));
    let used = false;
    current = mapStrings(current, (text) => {
      if (used || text !== target) return text;
      used = true;
      return `${text.slice(0, keep).replace(/…已截断$/, '')}…已截断`;
    });
  }
  if (fits(current, budget)) return current;
  return { truncated: true, note: NOTE_CUT };
}

function longestString(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    let best: string | undefined;
    for (const item of value) {
      const next = longestString(item);
      if (next && (!best || next.length > best.length)) best = next;
    }
    return best;
  }
  if (!isPlainObject(value)) return undefined;
  let best: string | undefined;
  for (const item of Object.values(value)) {
    const next = longestString(item);
    if (next && (!best || next.length > best.length)) best = next;
  }
  return best;
}

function mapStrings(value: unknown, map: (text: string) => string): unknown {
  if (typeof value === 'string') return map(value);
  if (Array.isArray(value)) return value.map((item) => mapStrings(item, map));
  if (!isPlainObject(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) out[key] = mapStrings(item, map);
  return out;
}

function fits(value: unknown, budget: number): boolean {
  const size = jsonSize(value);
  return size >= 0 && size <= budget;
}

function jsonSize(value: unknown): number {
  try {
    const json = JSON.stringify(value);
    return typeof json === 'string' ? json.length : -1;
  } catch {
    return -1;
  }
}

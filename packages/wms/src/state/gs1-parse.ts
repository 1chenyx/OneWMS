/**
 * GS1 码的纯解析。不查商品、不写事件。
 *
 * 认三种样子：
 *  - 括号码 `(01)0950…(17)251231(10)LOT(37)12`
 *  - 元素串，可变长度的位后面用分组符（ASCII 29）隔开，除非它在最后
 *  - 8 / 12 / 13 / 14 位纯数字，校验位正确时当作 GTIN
 *
 * 扫码枪有时在前面加符号标识 `]C1`、`]d2`、`]e0`，先剥掉。
 * 校验位不对的纯数字不当成 GS1，好让内部编码继续按普通文本走。
 * 带括号或分组符但结构坏了，要说明原因。
 *
 * 应用标识符白名单只决定哪些位出现在结果里。01 不在白名单时，元素串解不出商品码。
 * 单独一串合法 GTIN 不看白名单，它本身就是商品码。
 */

const GS = '\u001d';

/** 定长，后面不用分组符。长度是数据位，不含标识符本身。 */
const FIXED: Readonly<Record<string, number>> = {
  '00': 18,
  '01': 14,
  '02': 14,
  '11': 6,
  '12': 6,
  '13': 6,
  '15': 6,
  '16': 6,
  '17': 6,
  '20': 2,
};

/** 变长，最大长度。不在末尾时必须用分组符结束。 */
const VARIABLE_MAX: Readonly<Record<string, number>> = {
  '10': 20,
  '21': 20,
  '30': 8,
  '37': 8,
};

const AI_LABEL: Readonly<Record<string, string>> = {
  '01': '商品码',
  '10': '批次',
  '17': '效期',
  '21': '序列号',
  '30': '数量',
  '37': '数量',
};

export const GS1_DEFAULT_AIS = ['01', '10', '17', '37'] as const;

export interface Gs1Parsed {
  ok: true;
  kind: 'gs1';
  /** 14 位规范形。元素串里 01 被白名单拿掉时没有。 */
  gtin?: string;
  batchNo?: string;
  /** YYYY-MM-DD。日为 00 时取该月最后一天。 */
  expiry?: string;
  serial?: string;
  /** 码上的个数。没有数量位时是 1。 */
  count: number;
  /** 数量来自 30 或 37，不是缺省的 1。 */
  countFromCode: boolean;
}

export type Gs1Syntax =
  | Gs1Parsed
  | { ok: false; kind: 'plain'; reason: string }
  | { ok: false; kind: 'invalid'; reason: string };

function aiName(ai: string): string {
  return AI_LABEL[ai] ?? `应用标识符 ${ai}`;
}

/** 从右往左，奇数位（从 1 起）乘 3。data 不含校验位。 */
export function gtinCheckDigit(data: string): number {
  let sum = 0;
  for (let i = 0; i < data.length; i++) {
    const digit = data.charCodeAt(data.length - 1 - i) - 48;
    sum += digit * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

/** 8/12/13/14 位且校验位正确 → 14 位。否则 null。 */
export function canonicalGtin(raw: string): string | null {
  const text = raw.trim();
  if (!/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(text)) return null;
  const padded = text.padStart(14, '0');
  const expected = gtinCheckDigit(padded.slice(0, 13));
  if (expected !== padded.charCodeAt(13) - 48) return null;
  return padded;
}

function stripSymbology(raw: string): string {
  let text = raw.trim();
  if (/^\][A-Za-z0-9]{2}/.test(text)) text = text.slice(3);
  while (text.startsWith(GS)) text = text.slice(1);
  return text;
}

function known(ai: string): boolean {
  return Object.prototype.hasOwnProperty.call(FIXED, ai) || Object.prototype.hasOwnProperty.call(VARIABLE_MAX, ai);
}

function takeFixed(ai: string, rest: string): { ok: true; value: string; rest: string } | { ok: false; reason: string } {
  const n = FIXED[ai]!;
  const value = rest.slice(0, n);
  if (value.length < n || !/^\d+$/.test(value)) {
    return { ok: false, reason: `${aiName(ai)}长度不对` };
  }
  return { ok: true, value, rest: rest.slice(n) };
}

function takeVariable(
  ai: string,
  rest: string,
  separator: string,
): { ok: true; value: string; rest: string } | { ok: false; reason: string } {
  const max = VARIABLE_MAX[ai]!;
  const cut = rest.indexOf(separator);
  const value = (cut === -1 ? rest : rest.slice(0, cut)).replaceAll(GS, '');
  if (!value) return { ok: false, reason: `${aiName(ai)}是空的` };
  if (value.length > max) return { ok: false, reason: `${aiName(ai)}超长` };
  if ((ai === '30' || ai === '37') && !/^\d+$/.test(value)) {
    return { ok: false, reason: `${aiName(ai)}要是数字` };
  }
  return { ok: true, value, rest: cut === -1 ? '' : rest.slice(cut) };
}

function parseFields(
  input: string,
  variableEndsAt: string,
): { ok: true; fields: Record<string, string> } | { ok: false; reason: string } {
  let rest = input;
  const fields: Record<string, string> = {};
  while (rest.length > 0) {
    if (rest.startsWith(GS)) {
      rest = rest.slice(1);
      continue;
    }
    const ai = rest.slice(0, 2);
    if (!known(ai)) return { ok: false, reason: `不认识的应用标识符 ${ai}` };
    if (fields[ai] !== undefined) return { ok: false, reason: `${aiName(ai)}重复` };
    rest = rest.slice(2);
    const taken = ai in FIXED ? takeFixed(ai, rest) : takeVariable(ai, rest, variableEndsAt);
    if (!taken.ok) return taken;
    fields[ai] = taken.value;
    rest = taken.rest;
  }
  if (Object.keys(fields).length === 0) return { ok: false, reason: '条码里没有应用标识符' };
  return { ok: true, fields };
}

function parseParentheses(input: string): { ok: true; fields: Record<string, string> } | { ok: false; reason: string } {
  let rest = input.replace(/\s+/g, '');
  const fields: Record<string, string> = {};
  while (rest.length > 0) {
    const matched = /^\((\d{2,4})\)/.exec(rest);
    if (!matched) return { ok: false, reason: '括号没有成对' };
    const ai = matched[1]!;
    if (!known(ai)) return { ok: false, reason: `不认识的应用标识符 ${ai}` };
    if (fields[ai] !== undefined) return { ok: false, reason: `${aiName(ai)}重复` };
    rest = rest.slice(matched[0].length);
    if (ai in FIXED) {
      const taken = takeFixed(ai, rest);
      if (!taken.ok) return taken;
      fields[ai] = taken.value;
      rest = taken.rest;
      continue;
    }
    const next = rest.indexOf('(');
    const raw = next === -1 ? rest : rest.slice(0, next);
    const taken = takeVariable(ai, raw, '\u0000');
    if (!taken.ok) return taken;
    fields[ai] = taken.value;
    rest = next === -1 ? '' : rest.slice(next);
  }
  if (Object.keys(fields).length === 0) return { ok: false, reason: '条码里没有应用标识符' };
  return { ok: true, fields };
}

/** YYMMDD。年份：00–50 为 2000 年代，51–99 为 1900 年代。日为 00 表示该月最后一天。 */
export function gs1Date(yymmdd: string): string | null {
  if (!/^\d{6}$/.test(yymmdd)) return null;
  const yy = Number(yymmdd.slice(0, 2));
  const month = Number(yymmdd.slice(2, 4));
  const day = Number(yymmdd.slice(4, 6));
  if (month < 1 || month > 12) return null;
  const year = yy <= 50 ? 2000 + yy : 1900 + yy;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const date = day === 0 ? last : day;
  if (date < 1 || date > last) return null;
  const check = new Date(Date.UTC(year, month - 1, date));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== date) {
    return null;
  }
  const mm = String(month).padStart(2, '0');
  const dd = String(date).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

function finish(fields: Record<string, string>, whitelist: ReadonlySet<string>): Gs1Syntax {
  const keep = (ai: string) => whitelist.has(ai);
  let gtin: string | undefined;
  if (fields['01']) {
    const canonical = canonicalGtin(fields['01']);
    if (!canonical) return { ok: false, kind: 'invalid', reason: '商品码校验位不对' };
    if (keep('01')) gtin = canonical;
  }
  let batchNo: string | undefined;
  if (fields['10'] && keep('10')) batchNo = fields['10'];
  let expiry: string | undefined;
  if (fields['17'] && keep('17')) {
    const date = gs1Date(fields['17']);
    if (!date) return { ok: false, kind: 'invalid', reason: '效期不是合法日期' };
    expiry = date;
  }
  let serial: string | undefined;
  if (fields['21'] && keep('21')) serial = fields['21'];
  let count = 1;
  let countFromCode = false;
  const countAi = fields['37'] && keep('37') ? '37' : fields['30'] && keep('30') ? '30' : undefined;
  if (countAi) {
    count = Number(fields[countAi]);
    if (!Number.isInteger(count) || count <= 0) {
      return { ok: false, kind: 'invalid', reason: '数量要是正整数' };
    }
    countFromCode = true;
  }
  if (!gtin && fields['01'] && !keep('01')) {
    return { ok: false, kind: 'invalid', reason: '商品码不在启用的应用标识符里' };
  }
  return { ok: true, kind: 'gs1', ...(gtin ? { gtin } : {}), ...(batchNo ? { batchNo } : {}), ...(expiry ? { expiry } : {}), ...(serial ? { serial } : {}), count, countFromCode };
}

/**
 * 解析一串扫码内容。whitelist 是启用的应用标识符，缺省 01/10/17/37。
 */
export function parseGs1(raw: string, whitelist: readonly string[] = GS1_DEFAULT_AIS): Gs1Syntax {
  const text = stripSymbology(raw);
  if (!text) return { ok: false, kind: 'invalid', reason: '条码是空的' };
  const allowed = new Set(whitelist);
  if (text.includes('(')) {
    const parsed = parseParentheses(text);
    if (!parsed.ok) return { ok: false, kind: 'invalid', reason: parsed.reason };
    return finish(parsed.fields, allowed);
  }
  if (/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(text)) {
    const gtin = canonicalGtin(text);
    if (!gtin) return { ok: false, kind: 'plain', reason: '不是 GS1 结构，按普通文本处理' };
    return { ok: true, kind: 'gs1', gtin, count: 1, countFromCode: false };
  }
  const elementLike = text.includes(GS) || /^01\d{14}/.test(text) || /^(10|17|21|30|37)/.test(text);
  if (!elementLike) return { ok: false, kind: 'plain', reason: '不是 GS1 结构，按普通文本处理' };
  const parsed = parseFields(text, GS);
  if (!parsed.ok) {
    if (text.includes(GS) || /^01\d{14}/.test(text)) return { ok: false, kind: 'invalid', reason: parsed.reason };
    return { ok: false, kind: 'plain', reason: '不是 GS1 结构，按普通文本处理' };
  }
  return finish(parsed.fields, allowed);
}

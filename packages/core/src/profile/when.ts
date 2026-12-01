/**
 * WorkflowTransition.when 的语法与求值。
 *
 * 旧字符串只认 `module.{id}.enabled` 或其否定，原样留在已落盘事件里。
 * 新条件是一棵 JSON 树。没有 eval，没有函数调用，求值不读库。
 * 认不出的条件返回 false：脏配置不放行。
 */

import type { ModuleConfig } from './profile-types.js';

export type WhenCmp = 'eq' | 'ne' | 'lt' | 'lte' | 'gt' | 'gte';

export type WhenExpr =
  | { readonly op: 'module'; readonly id: string; readonly enabled: boolean }
  | { readonly op: 'cmp'; readonly field: string; readonly cmp: WhenCmp; readonly value: string | number | boolean | null }
  | { readonly op: 'in'; readonly field: string; readonly value: readonly (string | number)[] }
  | { readonly op: 'all' | 'any'; readonly args: readonly WhenExpr[] }
  | { readonly op: 'not'; readonly arg: WhenExpr };

export type WhenInput = string | WhenExpr;

const PATTERN_RE = /^(!?)(module\.[A-Za-z0-9][A-Za-z0-9._-]*)\.enabled$/;
const MODULE_ID_RE = /^module\.[A-Za-z0-9][A-Za-z0-9._-]*$/;
const FIELD_RE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const MAX_DEPTH = 8;
const MAX_ARGS = 32;

type WhenFieldChecker = (workflowId: string, fields: readonly string[]) => string | undefined;

let fieldChecker: WhenFieldChecker | undefined;

/** 领域包注册单据头字段。未注册时只做语法校验。 */
export function setWhenFieldChecker(checker: WhenFieldChecker | null): void {
  fieldChecker = checker ?? undefined;
}

export function whenFieldError(workflowId: string, when: unknown): string | undefined {
  if (!fieldChecker) return undefined;
  return fieldChecker(workflowId, collectWhenFields(when));
}

export function collectWhenFields(when: unknown): string[] {
  const out: string[] = [];
  walkFields(when, out);
  return out;
}

export function whenReferencesField(when: unknown): boolean {
  return collectWhenFields(when).length > 0;
}

function walkFields(when: unknown, out: string[]): void {
  if (!isRecord(when) || typeof when.op !== 'string') return;
  if ((when.op === 'cmp' || when.op === 'in') && typeof when.field === 'string') out.push(when.field);
  if ((when.op === 'all' || when.op === 'any') && Array.isArray(when.args)) {
    for (const arg of when.args) walkFields(arg, out);
  }
  if (when.op === 'not') walkFields(when.arg, out);
}

/** 合法返回 undefined。否则是给 WF_WHEN 用的原因。 */
export function whenSyntaxError(when: unknown): string | undefined {
  if (when === undefined) return undefined;
  if (typeof when === 'string') {
    if (when.includes('&&') || when.includes('||')) return '字符串条件不能用 && 或 ||';
    if (!PATTERN_RE.test(when)) return '字符串条件只允许 module.{id}.enabled 或其否定';
    return undefined;
  }
  return checkNode(when, 1);
}

function checkNode(node: unknown, depth: number): string | undefined {
  if (depth > MAX_DEPTH) return '条件嵌套超过 8 层';
  if (!isRecord(node) || typeof node.op !== 'string') return '条件必须是字符串或带 op 的对象';
  if (node.op === 'module') {
    if (typeof node.id !== 'string' || !MODULE_ID_RE.test(node.id)) return '模块 id 不合法';
    if (typeof node.enabled !== 'boolean') return '模块条件的 enabled 必须是布尔';
    return undefined;
  }
  if (node.op === 'cmp') {
    if (typeof node.field !== 'string' || !FIELD_RE.test(node.field)) return '字段名不合法';
    if (node.cmp !== 'eq' && node.cmp !== 'ne' && node.cmp !== 'lt' && node.cmp !== 'lte' && node.cmp !== 'gt' && node.cmp !== 'gte') {
      return '比较符不在白名单';
    }
    return cmpValueError(node.cmp, node.value);
  }
  if (node.op === 'in') {
    if (typeof node.field !== 'string' || !FIELD_RE.test(node.field)) return '字段名不合法';
    if (!Array.isArray(node.value) || node.value.length < 1 || node.value.length > 20) return 'in 的取值要有 1 到 20 个';
    const kind = typeof node.value[0];
    if (kind !== 'string' && kind !== 'number') return 'in 的元素只能是字符串或数字';
    for (const item of node.value) {
      if (typeof item !== kind) return 'in 的元素必须同为字符串或同为数字';
      if (typeof item === 'string' && item.length > 200) return '字符串字面量超过 200';
      if (typeof item === 'number' && !Number.isFinite(item)) return '数字必须是有限值';
    }
    return undefined;
  }
  if (node.op === 'all' || node.op === 'any') {
    if (!Array.isArray(node.args) || node.args.length < 1 || node.args.length > MAX_ARGS) return 'all 和 any 要有 1 到 32 个子条件';
    for (const arg of node.args) {
      const error = checkNode(arg, depth + 1);
      if (error) return error;
    }
    return undefined;
  }
  if (node.op === 'not') return checkNode(node.arg, depth + 1);
  return '运算符不在白名单';
}

function cmpValueError(cmp: string, value: unknown): string | undefined {
  if (cmp === 'lt' || cmp === 'lte' || cmp === 'gt' || cmp === 'gte') {
    return typeof value === 'number' && Number.isFinite(value) ? undefined : '大小比较的字面量必须是有限数字';
  }
  if (typeof value === 'string') return value.length > 200 ? '字符串字面量超过 200' : undefined;
  if (typeof value === 'number') return Number.isFinite(value) ? undefined : '数字必须是有限值';
  if (typeof value === 'boolean' || value === null) return undefined;
  return '等值比较的字面量只能是字符串、数字、布尔或 null';
}

export function describeWhenCondition(
  when: WhenInput | undefined,
  nameOf: (moduleId: string) => string,
): string {
  if (when === undefined || (typeof when === 'string' && when.trim() === '')) return '无额外条件';
  const text = describeNode(when, nameOf);
  if (text === undefined) return `条件无法识别：${clip(when)}`;
  return text;
}

function describeNode(when: WhenInput, nameOf: (moduleId: string) => string): string | undefined {
  if (typeof when === 'string') {
    const parsed = parseWhen(when);
    if (!parsed) return undefined;
    const name = nameOf(parsed.moduleId);
    return parsed.negated ? `仅当「${name}」未启用` : `仅当「${name}」启用`;
  }
  if (whenSyntaxError(when)) return undefined;
  if (when.op === 'module') {
    const name = nameOf(when.id);
    return when.enabled ? `仅当「${name}」启用` : `仅当「${name}」未启用`;
  }
  if (when.op === 'cmp') {
    const word = cmpWord(when.cmp);
    return `${when.field} ${word} ${literal(when.value)}`;
  }
  if (when.op === 'in') return `${when.field}属于 ${when.value.map(literal).join('、')}`;
  if (when.op === 'not') {
    const inner = describeNode(when.arg, nameOf);
    return inner ? `不满足：${inner}` : undefined;
  }
  const parts = when.args.map((arg) => describeNode(arg, nameOf));
  if (parts.some((part) => part === undefined)) return undefined;
  const label = when.op === 'all' ? '全部满足' : '任一满足';
  return `${label}：${parts.join('；')}`;
}

function cmpWord(cmp: WhenCmp): string {
  if (cmp === 'eq') return '等于';
  if (cmp === 'ne') return '不等于';
  if (cmp === 'lt') return '小于';
  if (cmp === 'lte') return '小于等于';
  if (cmp === 'gt') return '大于';
  return '大于等于';
}

function literal(value: string | number | boolean | null): string {
  if (value === null) return '空';
  if (typeof value === 'string') return value;
  return String(value);
}

export function evalWhenCondition(
  when: WhenInput | undefined,
  modules: Record<string, ModuleConfig>,
  fields: Record<string, unknown> = {},
): boolean {
  if (when === undefined || (typeof when === 'string' && when.trim() === '')) return true;
  if (typeof when === 'string') {
    const pattern = parseWhen(when);
    if (!pattern) return false;
    const enabled = modules[pattern.moduleId]?.enabled === true;
    return pattern.negated ? !enabled : enabled;
  }
  if (whenSyntaxError(when)) return false;
  return evalNode(when, modules, fields);
}

function evalNode(when: WhenExpr, modules: Record<string, ModuleConfig>, fields: Record<string, unknown>): boolean {
  if (when.op === 'module') {
    const enabled = modules[when.id]?.enabled === true;
    return when.enabled ? enabled : !enabled;
  }
  if (when.op === 'not') return !evalNode(when.arg, modules, fields);
  if (when.op === 'all') {
    for (const arg of when.args) {
      if (!evalNode(arg, modules, fields)) return false;
    }
    return true;
  }
  if (when.op === 'any') {
    for (const arg of when.args) {
      if (evalNode(arg, modules, fields)) return true;
    }
    return false;
  }
  if (when.op !== 'cmp' && when.op !== 'in') return false;
  if (!(when.field in fields)) return false;
  const actual = fields[when.field];
  if (when.op === 'in') {
    if (typeof actual !== 'string' && typeof actual !== 'number') return false;
    return when.value.some((item) => item === actual);
  }
  return compare(actual, when.cmp, when.value);
}

function compare(actual: unknown, cmp: WhenCmp, expected: string | number | boolean | null): boolean {
  if (cmp === 'lt' || cmp === 'lte' || cmp === 'gt' || cmp === 'gte') {
    if (typeof actual !== 'number' || typeof expected !== 'number') return false;
    if (cmp === 'lt') return actual < expected;
    if (cmp === 'lte') return actual <= expected;
    if (cmp === 'gt') return actual > expected;
    return actual >= expected;
  }
  const same = actual === expected;
  return cmp === 'eq' ? same : !same;
}

/** 一边是 not 且参数与另一边相同，或两边是互为否定的旧字符串。 */
export function whenIsComplement(left: WhenInput | undefined, right: WhenInput | undefined): boolean {
  if (left === undefined || right === undefined) return false;
  if (typeof left === 'string' && typeof right === 'string') {
    const flipped = left.startsWith('!') ? left.slice(1) : `!${left}`;
    return flipped === right;
  }
  if (isNot(left) && sameWhen(left.arg, right)) return true;
  if (isNot(right) && sameWhen(right.arg, left)) return true;
  return false;
}

function isNot(when: WhenInput): when is { op: 'not'; arg: WhenExpr } {
  return typeof when !== 'string' && when.op === 'not';
}

function sameWhen(left: WhenInput, right: WhenInput): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function parseWhen(when: string): { negated: boolean; moduleId: string } | undefined {
  const matched = PATTERN_RE.exec(when.trim());
  if (!matched) return undefined;
  return { negated: matched[1] === '!', moduleId: matched[2] };
}

function clip(when: unknown): string {
  const text = typeof when === 'string' ? when : JSON.stringify(when);
  return text.length > 80 ? text.slice(0, 80) : text;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

import type { AgentToolMeta } from './types.js';

/**
 * 并行小任务（编排层，不进工具总线、不落 oplog）。
 *
 * 同一步里相邻的读已经会一起执行。那只覆盖「模型这一步直接点名的工具」。
 * 一件用户请求若是多件互不依赖、而且各自还要加载说明再查再写的小任务，
 * 用本工具一次交出去：每件自己跑一个短循环，彼此并行，最后只把结论交回父任务。
 * 一次查询不要走这里。
 */

export const TASKS_PARALLEL_ID = 'tasks.parallel';

/** 一次交出去的小任务上限。再多会把模型调用成倍放大 */
export const TASKS_PARALLEL_MAX = 4;

/** 每件小任务自己的模型步数上限 */
export const TASK_CHILD_MAX_STEPS = 4;

/** 拼在子任务用户消息末尾。不改系统提示，父任务的前缀仍可缓存 */
export const CHILD_TASK_NOTE =
  '这是并行任务中的一件。只完成这一件，做完用一两句话交结果。不要向用户提问；缺信息就直接说明缺什么。';

const REQUEST_MAX = 400;

export interface ParallelTask {
  id: string;
  request: string;
}

export function parallelToolMeta(): AgentToolMeta {
  return {
    id: TASKS_PARALLEL_ID,
    label: '并行小任务',
    description:
      '把互不依赖、而且各自要好几步的小任务同时做完。一次查询不要放进来，那种在同一步里直接调用读工具。' +
      `tasks 最多 ${TASKS_PARALLEL_MAX} 件，每件有 id 和 request。子任务不能再拆，也不能向用户提问。`,
    parameters: {
      type: 'object',
      properties: {
        tasks: {
          type: 'array',
          description: '小任务。每件是 { id, request }：id 是短名字，request 只写要做的那一件',
          items: { type: 'object' },
        },
      },
      required: ['tasks'],
    },
    permission: 'read',
  };
}

export function parseParallelTasks(
  args: Record<string, unknown>,
): { ok: true; tasks: ParallelTask[] } | { ok: false; error: string } {
  const raw = args.tasks;
  if (!Array.isArray(raw) || raw.length === 0) {
    return { ok: false, error: 'tasks 要是至少一件小任务，每件包含 id 和 request' };
  }
  if (raw.length > TASKS_PARALLEL_MAX) {
    return {
      ok: false,
      error: `一次最多 ${TASKS_PARALLEL_MAX} 件。请少拆几件，或把一次查询直接发成读工具`,
    };
  }
  const tasks: ParallelTask[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!isPlainObject(item)) return { ok: false, error: '每一件都要是 { id, request }' };
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const request = typeof item.request === 'string' ? item.request.trim() : '';
    if (!id || id.length > 32 || /[\r\n]/.test(id)) {
      return { ok: false, error: 'id 要是不含换行的短名字，1 到 32 字' };
    }
    if (seen.has(id)) return { ok: false, error: `id「${id}」重复了` };
    seen.add(id);
    if (!request) return { ok: false, error: `「${id}」缺少 request` };
    if (request.length > REQUEST_MAX) {
      return { ok: false, error: `「${id}」的 request 太长。只写要做的那一件` };
    }
    tasks.push({ id, request });
  }
  return { ok: true, tasks };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

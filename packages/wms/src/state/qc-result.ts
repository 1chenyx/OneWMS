import type { PatchOp, WorkflowDef } from '@one/core';
import { QcResultError } from '../errors.js';

export type QcVerdict = 'pass' | 'concession' | 'fail';

const VERDICTS: readonly QcVerdict[] = ['pass', 'concession', 'fail'];

export function isQcVerdict(value: unknown): value is QcVerdict {
  return typeof value === 'string' && (VERDICTS as readonly string[]).includes(value);
}

/**
 * 走到已质检或质检不合格时必须带结果。
 * 合格、让步进入已质检；不合格进入质检不合格，不能上架。
 */
export function readQcVerdict(
  to: string,
  raw: unknown,
  note: unknown,
): { qcResult: QcVerdict; qcNote?: string } | undefined {
  const qcStep = to === 'inspected' || to === 'qc_failed';
  const noteText = typeof note === 'string' ? note.trim() : '';
  const notePresent = note !== undefined && note !== null && note !== '';
  const resultPresent = raw !== undefined && raw !== null && raw !== '';
  if (!qcStep) {
    if (resultPresent || notePresent) throw new QcResultError('只有质检才记录结果');
    return undefined;
  }
  if (notePresent && typeof note !== 'string') throw new QcResultError('质检说明要是文字');
  if (!isQcVerdict(raw)) throw new QcResultError('质检要选择合格、让步或不合格');
  if (to === 'inspected' && raw === 'fail') throw new QcResultError('不合格不能记成已质检');
  if (to === 'qc_failed' && raw !== 'fail') throw new QcResultError('只有不合格才进入质检不合格');
  return { qcResult: raw, ...(noteText ? { qcNote: noteText } : {}) };
}

/**
 * 老库没有「质检不合格」时补上。新库安装时已经贡献过，这里是空操作。
 * 不合格可以取消，并按已收数量扣回。不依赖单据冲销模块。
 */
export function inboundQcResultPatch(workflow: WorkflowDef): PatchOp[] | null {
  const ops: PatchOp[] = [];
  if (!workflow.states.some((state) => state.id === 'qc_failed')) {
    ops.push({
      op: 'add',
      path: '/workflows/inbound/states/-',
      value: { id: 'qc_failed', label: '质检不合格', providedBy: 'module.qc' },
    });
  }
  const hasFail = workflow.transitions.some((edge) => edge.from === 'received' && edge.to === 'qc_failed');
  const hasCancel = workflow.transitions.some((edge) => edge.from === 'qc_failed' && edge.to === 'canceled');
  if (!hasFail || !hasCancel) {
    const transitions = workflow.transitions.map((edge) => ({ ...edge }));
    if (!hasFail) {
      transitions.push({
        from: 'received',
        to: 'qc_failed',
        when: 'module.qc.enabled',
        effect: 'none' as const,
        providedBy: 'module.qc',
      });
    }
    if (!hasCancel) {
      transitions.push({
        from: 'qc_failed',
        to: 'canceled',
        effect: 'decrease' as const,
        providedBy: 'module.qc',
      });
    }
    ops.push({ op: 'replace', path: '/workflows/inbound/transitions', value: transitions });
  }
  return ops.length > 0 ? ops : null;
}

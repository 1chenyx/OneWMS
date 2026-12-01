import { describe, it, expect, afterEach } from 'vitest';
import {
  describeWhenCondition,
  evalWhenCondition,
  setWhenFieldChecker,
  validatePatch,
  whenFieldError,
  whenIsComplement,
  whenSyntaxError,
  type ModuleConfig,
  type ProfileSnapshot,
  type WhenExpr,
} from '../src/index.js';

const modules: Record<string, ModuleConfig> = {
  'module.putaway': { enabled: true, version: '0.1.0' },
  'module.expiry': { enabled: false, version: '0.1.0' },
};

describe('when 条件运行时求值（evalWhenCondition）', () => {
  it('undefined / 空串 → 无条件成立', () => {
    expect(evalWhenCondition(undefined, modules)).toBe(true);
    expect(evalWhenCondition('', modules)).toBe(true);
    expect(evalWhenCondition('   ', modules)).toBe(true);
  });

  it('module.{id}.enabled：已装且启用 → true', () => {
    expect(evalWhenCondition('module.putaway.enabled', modules)).toBe(true);
  });

  it('module.{id}.enabled：已装但停用 → false', () => {
    expect(evalWhenCondition('module.expiry.enabled', modules)).toBe(false);
  });

  it('module.{id}.enabled：未安装 → false（可选链语义）', () => {
    expect(evalWhenCondition('module.absent.enabled', modules)).toBe(false);
  });

  it('! 取反：停用模块取反 → true；启用模块取反 → false；未装取反 → true', () => {
    expect(evalWhenCondition('!module.expiry.enabled', modules)).toBe(true);
    expect(evalWhenCondition('!module.putaway.enabled', modules)).toBe(false);
    expect(evalWhenCondition('!module.absent.enabled', modules)).toBe(true);
  });

  it('无法识别的模式保守返回 false（脏配置不放行）', () => {
    expect(evalWhenCondition('roles.admin.enabled', modules)).toBe(false);
    expect(evalWhenCondition('module.x.y.z', modules)).toBe(false);
    expect(evalWhenCondition('anything else', modules)).toBe(false);
  });
});

const priorityUnder5: WhenExpr = { op: 'cmp', field: 'priority', cmp: 'lt', value: 5 };

function snapshot(): ProfileSnapshot {
  return {
    workspaceId: 't',
    version: 0,
    schema: { entities: {} },
    workflows: {},
    modules: {},
    roles: {},
  };
}

function addInbound(when: unknown) {
  return validatePatch(snapshot(), [
    {
      op: 'add',
      path: '/workflows/inbound',
      value: {
        states: [
          { id: 'created', label: '已创建' },
          { id: 'done', label: '完成' },
        ],
        transitions: [{ from: 'created', to: 'done', when }],
      },
    },
  ]);
}

describe('when 条件树', () => {
  afterEach(() => {
    setWhenFieldChecker(null);
  });

  it('比较、all、any、not，缺字段为假', () => {
    const fields = { priority: 3, direction: 'out' };
    expect(evalWhenCondition(priorityUnder5, modules, fields)).toBe(true);
    expect(evalWhenCondition(priorityUnder5, modules, {})).toBe(false);
    expect(evalWhenCondition(priorityUnder5, modules, { priority: '3' })).toBe(false);
    expect(
      evalWhenCondition(
        { op: 'all', args: [priorityUnder5, { op: 'module', id: 'module.putaway', enabled: true }] },
        modules,
        fields,
      ),
    ).toBe(true);
    expect(
      evalWhenCondition(
        { op: 'any', args: [{ op: 'cmp', field: 'priority', cmp: 'gt', value: 9 }, { op: 'not', arg: priorityUnder5 }] },
        modules,
        { priority: 8 },
      ),
    ).toBe(true);
    expect(
      evalWhenCondition({ op: 'in', field: 'direction', value: ['in', 'out'] }, modules, { direction: 'out' }),
    ).toBe(true);
    expect(evalWhenCondition({ op: 'in', field: 'qcResult', value: ['pass'] }, modules, {})).toBe(false);
  });

  it('中文短句；认不出就截断原文', () => {
    expect(describeWhenCondition(priorityUnder5, (id) => id)).toBe('priority 小于 5');
    expect(
      describeWhenCondition({ op: 'all', args: [priorityUnder5] }, (id) => id),
    ).toBe('全部满足：priority 小于 5');
    expect(describeWhenCondition('not a condition', (id) => id)).toBe('条件无法识别：not a condition');
  });

  it('非法字符串、空组合、深度超限是 WF_WHEN；未注册检查器时未知字段只过语法', () => {
    expect(whenSyntaxError('module.a.enabled && module.b.enabled')).toMatch(/&&/);
    expect(addInbound('module.a.enabled && module.b.enabled').errors.some((issue) => issue.code === 'WF_WHEN')).toBe(true);
    expect(whenSyntaxError({ op: 'all', args: [] })).toBeTruthy();
    expect(whenSyntaxError({ op: 'any', args: [] })).toBeTruthy();
    let deep: WhenExpr = { op: 'module', id: 'module.a', enabled: true };
    for (let i = 0; i < 7; i += 1) deep = { op: 'not', arg: deep };
    expect(whenSyntaxError(deep)).toBeUndefined();
    deep = { op: 'not', arg: deep };
    expect(whenSyntaxError(deep)).toMatch(/8/);
    expect(whenFieldError('inbound', { op: 'cmp', field: 'daysLeft', cmp: 'lt', value: 30 })).toBeUndefined();
    expect(addInbound({ op: 'cmp', field: 'daysLeft', cmp: 'lt', value: 30 }).errors.some((issue) => issue.code === 'WF_WHEN_FIELD')).toBe(false);
  });

  it('已注册检查器时，inbound 上的未知字段是 WF_WHEN_FIELD，其它流程只查语法', () => {
    setWhenFieldChecker((workflowId, fields) => {
      if (workflowId !== 'inbound' && workflowId !== 'outbound') return undefined;
      const allowed = new Set(['direction', 'priority', 'replenishment', 'batchConstraint', 'locationConstraint', 'qcResult']);
      const bad = fields.find((field) => !allowed.has(field));
      return bad ? `字段 ${bad} 不在单据头` : undefined;
    });
    const bad = { op: 'cmp' as const, field: 'daysLeft', cmp: 'lt' as const, value: 30 };
    expect(whenFieldError('inbound', bad)).toMatch(/daysLeft/);
    expect(whenFieldError('returns', bad)).toBeUndefined();
    expect(addInbound(bad).errors.some((issue) => issue.code === 'WF_WHEN_FIELD')).toBe(true);
    expect(addInbound(priorityUnder5).errors.some((issue) => issue.code === 'WF_WHEN' || issue.code === 'WF_WHEN_FIELD')).toBe(false);
  });

  it('互补：旧字符串取反，或一边是 not', () => {
    expect(whenIsComplement('module.putaway.enabled', '!module.putaway.enabled')).toBe(true);
    expect(whenIsComplement('!module.putaway.enabled', 'module.putaway.enabled')).toBe(true);
    const on: WhenExpr = { op: 'module', id: 'module.putaway', enabled: true };
    expect(whenIsComplement({ op: 'not', arg: on }, on)).toBe(true);
    expect(whenIsComplement(on, priorityUnder5)).toBe(false);
  });
});

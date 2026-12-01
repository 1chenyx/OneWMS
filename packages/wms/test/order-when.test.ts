import { describe, expect, it } from 'vitest';
import { evalWhenCondition, whenReferencesField, type ModuleConfig, type WhenExpr } from '../../core/src/profile/when.ts';
import {
  effectsMatch,
  orderWhenBag,
  pickingCloseTarget,
  wavedToPickingEffects,
} from '../src/state/order-when.ts';

const modules: Record<string, ModuleConfig> = {};

function evalWhen(when: unknown, fields: Record<string, unknown>): boolean {
  return evalWhenCondition(when as WhenExpr | string | undefined, modules, fields);
}

describe('单据头条件袋', () => {
  it('缺席的约束不放进袋子，优先级缺席按 5', () => {
    expect(
      orderWhenBag({
        direction: 'out',
        replenishment: false,
        batchConstraint: null,
        locationConstraint: null,
        qcResult: null,
      }),
    ).toEqual({ direction: 'out', priority: 5, replenishment: false });
    expect(
      orderWhenBag({
        direction: 'in',
        priority: 1,
        replenishment: true,
        batchConstraint: 'lock',
        locationConstraint: 'prefer',
        qcResult: 'pass',
      }),
    ).toEqual({
      direction: 'in',
      priority: 1,
      replenishment: true,
      batchConstraint: 'lock',
      locationConstraint: 'prefer',
      qcResult: 'pass',
    });
  });
});

describe('拣货关单与波次效果', () => {
  const picked: WhenExpr = { op: 'cmp', field: 'priority', cmp: 'lt', value: 5 };
  const edges = [
    { from: 'picking', to: 'picked', when: picked },
    { from: 'picking', to: 'shipped' },
  ];

  it('没有字段条件时共用一个目标', () => {
    const plain = [{ from: 'picking', to: 'picked' }];
    const plan = pickingCloseTarget(plain, [{ priority: 1 }, { priority: 9 }], evalWhen, whenReferencesField);
    expect(plan).toEqual({ split: false, toState: 'picked' });
  });

  it('两张单目标不同则分裂', () => {
    const plan = pickingCloseTarget(
      edges,
      [{ priority: 1 }, { priority: 9 }],
      evalWhen,
      whenReferencesField,
    );
    expect(plan).toEqual({ split: true });
  });

  it('两张单目标相同则不分裂', () => {
    const plan = pickingCloseTarget(
      edges,
      [{ priority: 1 }, { priority: 2 }],
      evalWhen,
      whenReferencesField,
    );
    expect(plan).toEqual({ split: false, toState: 'picked' });
  });

  it('波次两单效果不一致', () => {
    const waveEdges = [
      { from: 'waved', to: 'picking', when: { op: 'cmp', field: 'priority', cmp: 'gte', value: 5 }, effect: 'check' },
      { from: 'waved', to: 'picking', when: picked, effect: 'none' },
    ];
    const split = wavedToPickingEffects(waveEdges, [{ priority: 9 }, { priority: 1 }], evalWhen);
    expect(split).toEqual(['check', 'none']);
    expect(effectsMatch(split)).toBe(false);
    const same = wavedToPickingEffects(waveEdges, [{ priority: 9 }, { priority: 6 }], evalWhen);
    expect(effectsMatch(same)).toBe(true);
    expect(effectsMatch([undefined, undefined])).toBe(true);
  });
});

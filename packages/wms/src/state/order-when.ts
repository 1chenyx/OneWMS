/**
 * 单据头条件袋。只放调用方已经拿在手里的字段，不查库，不读 extData。
 * 这个文件不引用 @one/core，前端可以单独打包。
 */

export const ORDER_WHEN_FIELDS = [
  'direction',
  'priority',
  'replenishment',
  'batchConstraint',
  'locationConstraint',
  'qcResult',
] as const;

export function orderWhenBag(order: {
  direction: string;
  priority?: number;
  replenishment?: boolean;
  batchConstraint?: 'prefer' | 'lock' | null;
  locationConstraint?: 'prefer' | 'lock' | null;
  qcResult?: 'pass' | 'concession' | 'fail' | null;
}): Record<string, string | number | boolean> {
  const bag: Record<string, string | number | boolean> = {
    direction: order.direction === 'in' ? 'in' : 'out',
    priority: typeof order.priority === 'number' ? order.priority : 5,
    replenishment: order.replenishment === true,
  };
  if (order.batchConstraint === 'prefer' || order.batchConstraint === 'lock') bag.batchConstraint = order.batchConstraint;
  if (order.locationConstraint === 'prefer' || order.locationConstraint === 'lock') bag.locationConstraint = order.locationConstraint;
  if (order.qcResult === 'pass' || order.qcResult === 'concession' || order.qcResult === 'fail') bag.qcResult = order.qcResult;
  return bag;
}

export interface WhenEdge<E extends string = string> {
  readonly from: string;
  readonly to: string;
  readonly when?: unknown;
  readonly effect?: E;
}

/** 拣货关单的目标。边上没有字段条件时，所有单共用今天这一个目标。 */
export function pickingCloseTarget(
  edges: readonly WhenEdge[],
  orders: readonly Record<string, unknown>[],
  evalWhen: (when: unknown, fields: Record<string, unknown>) => boolean,
  referencesField: (when: unknown) => boolean,
): { split: false; toState: 'picked' | 'shipped' } | { split: true } {
  const closeTo = (fields: Record<string, unknown>): 'picked' | 'shipped' => {
    const active = edges.filter((edge) => evalWhen(edge.when, fields));
    return active.some((edge) => edge.from === 'picking' && edge.to === 'picked') ? 'picked' : 'shipped';
  };
  if (!edges.some((edge) => referencesField(edge.when))) {
    return { split: false, toState: closeTo({}) };
  }
  const targets = new Set(orders.map((order) => closeTo(order)));
  if (targets.size > 1) return { split: true };
  return { split: false, toState: targets.values().next().value ?? 'shipped' };
}

/** 每张单在 waved→picking 上选中的第一条边的 effect。没有这条边则是 undefined。 */
export function wavedToPickingEffects<E extends string>(
  edges: readonly WhenEdge<E>[],
  orders: readonly Record<string, unknown>[],
  evalWhen: (when: unknown, fields: Record<string, unknown>) => boolean,
): (E | undefined)[] {
  return orders.map((order) => {
    const active = edges.filter((edge) => evalWhen(edge.when, order));
    return active.find((edge) => edge.from === 'waved' && edge.to === 'picking')?.effect;
  });
}

/** 每张单在 batched→picking 上选中的第一条边的 effect。没有这条边则是 undefined。 */
export function batchedToPickingEffects<E extends string>(
  edges: readonly WhenEdge<E>[],
  orders: readonly Record<string, unknown>[],
  evalWhen: (when: unknown, fields: Record<string, unknown>) => boolean,
): (E | undefined)[] {
  return orders.map((order) => {
    const active = edges.filter((edge) => evalWhen(edge.when, order));
    return active.find((edge) => edge.from === 'batched' && edge.to === 'picking')?.effect;
  });
}

export function effectsMatch(effects: readonly (string | undefined)[]): boolean {
  if (effects.length === 0) return true;
  return effects.every((effect) => effect === effects[0]);
}

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OneCore } from '@one/core';
import { WmsDomain } from '../src/index.js';

/**
 * 配置助手看到的影响报告要写出打开、关掉和改规则的具体效果。
 */

let core: OneCore;
let ws: ReturnType<WmsDomain['workspace']>;

beforeEach(() => {
  core = OneCore.open(':memory:');
  ws = WmsDomain.attach(core).workspace('ws-impact');
});

afterEach(() => {
  core.close();
});

describe('配置影响报告', () => {
  it('打开释放时写明新单要先放行', () => {
    const { report } = ws.profile.propose('ai:test', [
      { op: 'replace', path: '/modules/module.release/enabled', value: true },
    ]);
    const line = report.items.find((item) => item.kind === 'module.enabled')?.description ?? '';
    expect(line).toContain('打开「订单释放」');
    expect(line).toContain('新出库单先停在待释放');
    expect(line).toContain('已经做完的单据不变');
  });

  it('改批次怎么扣时写明先扣哪一批', () => {
    const { report } = ws.profile.propose('ai:test', [
      { op: 'replace', path: '/modules/core.wms/settings/defaultAllocation', value: 'fefo' },
    ]);
    const line = report.items.find((item) => item.kind === 'module.settings')?.description ?? '';
    expect(line).toContain('先到期先出');
    expect(line).toContain('先扣快过期的');
    expect(line).toContain('已经开出的单还是原来的批次');
  });

  it('打开过期拦截时写明今天到期的还能出', () => {
    const { report } = ws.profile.propose('ai:test', [
      { op: 'replace', path: '/modules/core.wms/settings/blockExpiredOutbound', value: true },
    ]);
    const line = report.items.find((item) => item.kind === 'module.settings')?.description ?? '';
    expect(line).toContain('打开过期拦截');
    expect(line).toContain('今天到期的还能出');
  });
});

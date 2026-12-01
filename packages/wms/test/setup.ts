import { expect } from 'vitest';
import { WmsDomain } from '../src/index.js';
import { releaseFlowGates } from './direct-ship.js';

/**
 * 既有用例测的是收货、上架、拣货和发货。
 * 质检、波次、打包、装车默认开着，这里先关掉，避免每条老用例都改一步。
 * 订单释放也默认开着，除了它自己的用例，一律关掉。
 * 种子不关。阶段流程、组波、字段条件分裂只关释放，质检和波次仍开着。
 * 释放自己的用例在文件里关波次：这里再关会被下一次工具调用盖回去。
 * 每次 workspace() 都会再关一次（工具调用会重新取工作区），所以要测组波的文件必须整份跳过。
 */
/** 订单释放默认开着。既有用例仍从已创建往下走，这里关掉。释放自己的用例留着。 */
function turnOffRelease(ws: ReturnType<WmsDomain['workspace']>): void {
  if (ws.profile.getSnapshot().modules['module.release']?.enabled !== true) return;
  const { proposalId } = ws.profile.propose(
    'user:tester',
    [{ op: 'replace', path: '/modules/module.release/enabled', value: false }],
    '测试跳过订单释放',
  );
  ws.profile.confirm(proposalId, 'user:tester');
}

const orig = WmsDomain.prototype.workspace;
WmsDomain.prototype.workspace = function (this: WmsDomain, id: string) {
  const ws = orig.call(this, id);
  const path = expect.getState().testPath ?? '';
  if (path.includes('profile-seed')) return ws;
  if (
    !path.includes('stage-flow') &&
    !path.includes('wave-batch') &&
    !path.includes('when-effect') &&
    !path.includes('release.test')
  ) {
    releaseFlowGates(ws);
  }
  if (!path.includes('release.test')) turnOffRelease(ws);
  return ws;
};

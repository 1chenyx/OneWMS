import { isIntegrationConfigPath, ProfileValidationError, type PatchOp, type ToolDefinition } from '@one/core';
import { def, type WorkspaceResolver } from './tool-def.js';

/**
 * integration.propose —— 对接配置的慢通道入口。
 *
 * 只接受 module.integration 上的补丁（启用开关、connectors、节奏）。
 * 字段、流程、编号和其他模块仍走 profile.propose。确认权不在这个工具里。
 */

export function createIntegrationProposeTool(resolveWorkspace: WorkspaceResolver): ToolDefinition {
  return def({
    id: 'integration.propose',
    label: '提议对接变更',
    description:
      '提交一份只改对接模块的 JSON Patch（RFC 6902 子集：add/replace/remove）。' +
      '允许的路径只有 /modules/module.integration 及其子路径，包括启用开关和 connectors 设置。' +
      '字段、流程、编号、其他模块一律拒绝，那些用 profile.propose。' +
      '密钥不要写进 patch。' +
      '本工具只生成待确认提议并返回影响报告——必须把报告内容如实转述给用户，等待用户亲自确认后配置才会生效；你无权代替用户确认，也不要声称已应用。',
    permission: 'write',
    parameters: {
      type: 'object',
      properties: {
        patch: {
          type: 'array',
          description: 'JSON Patch 操作数组，每项 { op, path, value }，path 必须落在对接模块上',
          items: { type: 'object' },
        },
        note: {
          type: 'string',
          description: '一句话说明这次对接变更的意图（会显示在确认界面）',
        },
      },
      required: ['patch'],
    },
    handler: (params, ctx) => {
      const { patch, note } = params as { patch: PatchOp[]; note?: string };
      if (!Array.isArray(patch) || patch.length === 0) {
        throw new ProfileValidationError('对接提议至少要有一条补丁。');
      }
      const outside = patch.find((op) => !isIntegrationConfigPath(op?.path ?? ''));
      if (outside) {
        throw new ProfileValidationError(
          `integration.propose 只改对接模块。${outside.path || '这条补丁'} 不在范围内，仓库配置用 profile.propose。这次没有生成提议。`,
        );
      }
      const { proposalId, report } = resolveWorkspace(ctx.workspaceId).profile.propose(ctx.actor, patch, note);
      return {
        proposalId,
        report,
        pendingConfirm: true,
        hint: '对接提议已生成，等待用户确认。请将上述影响报告如实转述给用户。',
      };
    },
  });
}

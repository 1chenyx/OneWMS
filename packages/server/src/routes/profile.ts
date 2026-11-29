import { patchAudience } from '@one/core';
import { Hono } from 'hono';
import type { AppContext } from '../context.js';
import { resolveActor } from '../actor.js';
import { forbidUnless } from '../rbac/auth-middleware.js';

/**
 * GET /api/profile/snapshot —— Profile 快照（确认界面的「现状」数据源）。
 * GET /api/profile/catalog —— 已安装模块的名字、说明和流程贡献。不含工具与参数。
 * POST /api/profile/propose —— 流程页、模块页、对接页的慢通道入口。
 * 对接模块的补丁走 integration.propose，其余走 profile.propose。
 * 两条都只产生待确认提议。confirm/reject 在 /api/proposals，确认权在用户。
 */
export function profileRoutes(ctx: AppContext): Hono {
  return new Hono()
    .get('/snapshot', (c) => c.json(ctx.ws.profile.getSnapshot()))
    .get('/catalog', (c) => c.json(catalogOf(ctx)))
    .post('/propose', async (c) => {
      const body = (await c.req.json()) as { patch?: unknown; note?: string };
      const audience = Array.isArray(body.patch) ? patchAudience(body.patch) : 'config';
      if (audience === 'mixed') {
        return c.json(
          { code: 'INTEGRATION_SCOPE', message: '对接配置要单独提议，不要和仓库配置写在同一次变更里。' },
          400,
        );
      }
      const permission = audience === 'integration' ? 'integration.propose' : 'config.propose';
      const denied = forbidUnless(ctx, c, permission);
      if (denied) return denied;
      const toolId = audience === 'integration' ? 'integration.propose' : 'profile.propose';
      return c.json(
        await ctx.ws.tools.invoke(toolId, { patch: body.patch, note: body.note }, resolveActor(ctx, c)),
        201,
      );
    });
}

/** 给流程页用的薄目录。基础流程算仓储骨架，不算某个模块「贡献」出来的步骤。 */
function catalogOf(ctx: AppContext) {
  return {
    modules: ctx.ws.modules.listInstalled().map((installed) => {
      const manifest = installed.manifest;
      const contributes = manifest?.workflows?.contributes ?? {};
      return {
        id: installed.id,
        name: manifest?.name ?? installed.id,
        description: manifest?.description ?? '',
        system: installed.id.startsWith('core.'),
        contributions: Object.entries(contributes).map(([workflowKey, contribution]) => ({
          workflowKey,
          states: contribution.states.map((state) => ({ id: state.id, label: state.label })),
          transitions: contribution.transitions.map((edge) => ({
            from: edge.from,
            to: edge.to,
            ...(edge.when ? { when: edge.when } : {}),
            ...(edge.effect ? { effect: edge.effect } : {}),
          })),
        })),
      };
    }),
  };
}

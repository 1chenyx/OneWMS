import { Hono } from 'hono';
import { AGENT_CATALOG_REVISION, AI_MODULE_ID, agentToolCatalog, agentsVisibleToActor, readAgentDefs } from '@one/ai';
import type { AppContext } from '../context.js';
import { resolveActor } from '../actor.js';
import { platformActorTrusted } from '../rbac/auth-middleware.js';

/**
 * AI 助手管理端点（M16）：
 *  - GET /api/agents：仍是这一条。定义清单 + 工具目录（A.4，不按角色再砍）。
 *    平台旗标开启时 admin / owner 拿到 readAgentDefs 全量；
 *    viewer / clerk 去掉 allowedRoles 非空且不含自己的助手。旗标关闭则忽略名单。
 *  - POST /api/agents/propose：正文数组整体 replace settings.agents，经 profile.propose。
 *    不把调用者看不见的助手填回去。平台旗标下只有 admin / owner 能提交。
 */
export function agentRoutes(ctx: AppContext): Hono {
  return new Hono()
    .get('/', (c) =>
      c.json({
        agents: agentsVisibleToActor(readAgentDefs(ctx.ws), {
          platformTrusted: platformActorTrusted(),
          role: c.req.header('x-one-role')?.trim(),
        }),
        tools: agentToolCatalog(ctx.ws).map(({ id, label, description, permission }) => ({
          id,
          label,
          description,
          permission,
        })),
      }),
    )
    .post('/propose', async (c) => {
      // viewer / clerk 的过滤清单不能拿来覆盖全表。本机模式不看角色。
      if (platformActorTrusted()) {
        const role = c.req.header('x-one-role')?.trim() ?? '';
        if (role !== 'admin' && role !== 'owner') {
          return c.json({ code: 'FORBIDDEN', message: '角色不够' }, 403);
        }
      }
      const body = await c.req.json().catch(() => ({}) as { agents?: unknown; note?: unknown });
      if (!Array.isArray(body.agents)) {
        return c.json({ code: 'BAD_REQUEST', message: 'agents 必须是数组' }, 400);
      }
      const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim() : '更新 AI 助手定义';
      const settings = ctx.ws.profile.getSnapshot().modules[AI_MODULE_ID]?.settings;
      // 整表替换。不要把看不见的助手按 id 填回去，否则管理员无法删除。
      const patch: { op: 'add' | 'replace'; path: string; value: unknown }[] = [
        { op: 'replace', path: `/modules/${AI_MODULE_ID}/settings/agents`, value: body.agents },
      ];
      // 盖章之后，读取不再把缺席的系统对接助手补回来。删掉它再保存，就会保持删掉。
      if (settings && settings.agentCatalogRevision !== AGENT_CATALOG_REVISION) {
        const exists = Object.prototype.hasOwnProperty.call(settings, 'agentCatalogRevision');
        patch.push({
          op: exists ? 'replace' : 'add',
          path: `/modules/${AI_MODULE_ID}/settings/agentCatalogRevision`,
          value: AGENT_CATALOG_REVISION,
        });
      }
      // 与管理页其他写操作同模式（wms.ts）：人操作走 user:local actor，
      // 经工具总线（护栏 + 审计免费）；与 AI 通道的 actor=ai:{id} 审计可辨
      const result = await ctx.ws.tools.invoke(
        'profile.propose',
        { patch, note },
        resolveActor(ctx, c),
      );
      return c.json(result, 201);
    });
}

import { patchAudience } from '@one/core';
import { Hono } from 'hono';
import type { AppContext } from '../context.js';
import { resolveActor } from '../actor.js';
import { forbidUnless } from '../rbac/auth-middleware.js';

/**
 * 提议确认端点——人类的确认入口（REST），永不注册为 AI 工具
 * （§4.1 确认权不可委托的传输层落实：AI 经 /api/chat 走工具总线，拿不到这里）。
 */
export function proposalRoutes(ctx: AppContext): Hono {
  return new Hono()
    .get('/', (c) => c.json(ctx.ws.profile.listPending()))
    .get('/:id', (c) => c.json(ctx.ws.profile.getProposal(c.req.param('id'))))
    .post('/:id/confirm', async (c) => {
      const denied = forbidProposal(ctx, c);
      if (denied) return denied;
      const body = await c.req.json().catch(() => ({}) as { by?: string });
      // 默认确认者带节点后缀（同步通道唯一）；body.by 预留未来多用户身份
      const by = typeof body.by === 'string' && body.by ? body.by : resolveActor(ctx, c);
      const result = ctx.ws.profile.confirm(c.req.param('id'), by);
      return c.json(result);
    })
    .post('/:id/reject', async (c) => {
      const denied = forbidProposal(ctx, c);
      if (denied) return denied;
      ctx.ws.profile.reject(c.req.param('id'));
      return c.json({ ok: true });
    });
}

/** 对接提议要 integration.confirm，其余要 config.confirm。两边都碰到时两条都要。 */
function forbidProposal(ctx: AppContext, c: Parameters<typeof forbidUnless>[1]): Response | null {
  const id = c.req.param('id');
  if (!id) return c.json({ code: 'NOT_FOUND', message: '没有这条提议' }, 404);
  const proposal = ctx.ws.profile.getProposal(id);
  if (proposal.kind !== 'patch') return forbidUnless(ctx, c, 'config.confirm');
  const audience = patchAudience(proposal.patch);
  if (audience === 'integration') return forbidUnless(ctx, c, 'integration.confirm');
  if (audience === 'mixed') {
    return forbidUnless(ctx, c, 'config.confirm') ?? forbidUnless(ctx, c, 'integration.confirm');
  }
  return forbidUnless(ctx, c, 'config.confirm');
}

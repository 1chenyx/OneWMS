import { afterEach, describe, expect, it } from 'vitest';
import { type LlmProvider, type LlmTurnRequest, type LlmTurnResponse } from '@one/ai';
import { createApp, createAppContext, type AppContext } from '../src/index.js';

/**
 * allowedRoles 只做额外拒绝：同一条 GET /api/agents，
 * 平台旗标下 admin / owner 看全量，viewer / clerk 按名单隐藏。
 * 不把过滤结果填回 propose，也不把写工具交给只读用户。
 */

let ctx: AppContext | undefined;

afterEach(() => {
  ctx?.close();
  ctx = undefined;
  delete process.env.ONE_TRUST_ACTOR_HEADER;
});

const USER = '11111111-1111-4111-8111-111111111111';
const NODE = '22222222-2222-4222-8222-222222222222';

const AGENTS = [
  {
    id: 'general',
    name: '通用助手',
    description: '不限制谁可以选用',
    systemPrompt: '你是通用仓库助手。',
    tools: ['wms.inventory.query', 'wms.sku.create'],
    toolGrant: 'custom' as const,
  },
  {
    id: 'secret',
    name: '所有者助手',
    description: '只有所有者可以选用',
    systemPrompt: '你只服务所有者。',
    tools: ['wms.sku.create', 'wms.inventory.query'],
    toolGrant: 'custom' as const,
    allowedRoles: ['owner'],
  },
  {
    id: 'floor',
    name: '现场助手',
    description: '现场可以选用',
    systemPrompt: '你服务现场。',
    tools: ['wms.sku.resolve', 'wms.sku.create', 'profile.propose'],
    toolGrant: 'custom' as const,
    allowedRoles: ['viewer', 'clerk'],
  },
];

function roleHeaders(role?: string): Record<string, string> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (!role) return headers;
  headers['x-one-role'] = role;
  headers['x-one-user-id'] = USER;
  headers['x-one-node-id'] = NODE;
  return headers;
}

function scripted(seen: LlmTurnRequest[]): LlmProvider {
  return {
    async completeTurn(req) {
      if (req.system.includes('记忆提取器')) return { text: '{"save":[],"forget":[]}', toolCalls: [] };
      seen.push(req);
      return { text: '好', toolCalls: [] } satisfies LlmTurnResponse;
    },
  };
}

function open(provider?: LlmProvider): ReturnType<typeof createApp> {
  ctx?.close();
  ctx = createAppContext({
    dbPath: ':memory:',
    workspaceId: 'ws-agent-roles',
    provider,
    aiConfig: provider ? { baseUrl: 'http://127.0.0.1:11434', model: 'test-model' } : undefined,
  });
  return createApp(ctx);
}

async function post(app: ReturnType<typeof createApp>, url: string, body: unknown, role?: string) {
  return app.request(url, { method: 'POST', headers: roleHeaders(role), body: JSON.stringify(body) });
}

async function seed(app: ReturnType<typeof createApp>): Promise<void> {
  const propose = await post(app, '/api/agents/propose', { agents: AGENTS });
  expect(propose.status).toBe(201);
  const { proposalId } = (await propose.json()) as { proposalId: string };
  const confirm = await post(app, `/api/proposals/${proposalId}/confirm`, {});
  expect(confirm.status).toBe(200);
}

async function catalog(app: ReturnType<typeof createApp>, role?: string) {
  const res = await app.request('/api/agents', { headers: roleHeaders(role) });
  expect(res.status).toBe(200);
  return (await res.json()) as {
    agents: Array<{ id: string; allowedRoles?: string[]; tools: string[] }>;
    tools: Array<{ id: string; permission: string }>;
  };
}

function toolIds(seen: readonly LlmTurnRequest[]): Set<string> {
  const ids = new Set<string>();
  for (const req of seen) {
    for (const tool of req.tools) ids.add(tool.id);
  }
  return ids;
}

describe('allowedRoles 只做额外拒绝', () => {
  it('admin 的 GET 含 owner 助手，用这份 GET 组出的 propose 仍含它；viewer 看不到，也不能整表覆盖', async () => {
    const seen: LlmTurnRequest[] = [];
    const app = open(scripted(seen));
    await seed(app);
    process.env.ONE_TRUST_ACTOR_HEADER = '1';

    const admin = await catalog(app, 'admin');
    const owner = await catalog(app, 'owner');
    expect(admin.agents.map((agent) => agent.id)).toEqual(['general', 'secret', 'floor']);
    expect(owner.agents.map((agent) => agent.id)).toEqual(['general', 'secret', 'floor']);
    expect(admin.agents.find((agent) => agent.id === 'secret')?.allowedRoles).toEqual(['owner']);
    expect(admin.tools.some((tool) => tool.id === 'wms.sku.create')).toBe(true);

    const propose = await post(app, '/api/agents/propose', { agents: admin.agents }, 'admin');
    expect(propose.status).toBe(201);
    const { proposalId } = (await propose.json()) as { proposalId: string };
    const detail = (await (await app.request(`/api/proposals/${proposalId}`)).json()) as {
      patch: Array<{ path: string; value: unknown }>;
    };
    const agentsOp = detail.patch.find((op) => op.path.endsWith('/settings/agents'));
    expect(agentsOp?.value).toEqual(admin.agents);

    const viewer = await catalog(app, 'viewer');
    const clerk = await catalog(app, 'clerk');
    expect(viewer.agents.map((agent) => agent.id)).toEqual(['general', 'floor']);
    expect(clerk.agents.map((agent) => agent.id)).toEqual(['general', 'floor']);

    const named = await post(app, '/api/chat/sessions/s-secret/message', { message: '看一下库存', agentId: 'secret' }, 'viewer');
    expect(named.status).toBe(404);
    expect(((await named.json()) as { code: string }).code).toBe('AGENT_NOT_FOUND');
    expect(seen).toHaveLength(0);

    const filtered = await post(app, '/api/agents/propose', { agents: viewer.agents }, 'viewer');
    expect(filtered.status).toBe(403);
    expect(((await filtered.json()) as { code: string }).code).toBe('FORBIDDEN');
    const full = await post(app, '/api/agents/propose', { agents: admin.agents }, 'viewer');
    expect(full.status).toBe(403);
    const clerkPropose = await post(app, '/api/agents/propose', { agents: admin.agents }, 'clerk');
    expect(clerkPropose.status).toBe(403);

    const still = await catalog(app, 'admin');
    expect(still.agents.find((agent) => agent.id === 'secret')?.allowedRoles).toEqual(['owner']);
  });

  it('允许选用也不把写工具交给 viewer，clerk 仍看不见 profile.propose', async () => {
    const seen: LlmTurnRequest[] = [];
    const app = open(scripted(seen));
    await seed(app);
    process.env.ONE_TRUST_ACTOR_HEADER = '1';

    const viewer = await post(app, '/api/chat/sessions/s-floor/message', { message: '看一下库存', agentId: 'floor' }, 'viewer');
    expect(viewer.status).toBe(200);
    await viewer.text();
    const viewerIds = toolIds(seen);
    expect(viewerIds.has('wms.sku.resolve')).toBe(true);
    expect(viewerIds.has('wms.sku.create')).toBe(false);
    expect(viewerIds.has('profile.propose')).toBe(false);
    expect(seen.some((req) => req.tools.some((tool) => tool.permission === 'write'))).toBe(false);

    seen.length = 0;
    const clerk = await post(app, '/api/chat/sessions/s-clerk/message', { message: '看一下库存', agentId: 'floor' }, 'clerk');
    expect(clerk.status).toBe(200);
    await clerk.text();
    const clerkIds = toolIds(seen);
    expect(clerkIds.has('wms.sku.create')).toBe(true);
    expect(clerkIds.has('profile.propose')).toBe(false);
  });

  it('本机模式（旗标关闭）不按 allowedRoles 过滤', async () => {
    const seen: LlmTurnRequest[] = [];
    const app = open(scripted(seen));
    await seed(app);
    delete process.env.ONE_TRUST_ACTOR_HEADER;

    const listed = await catalog(app, 'viewer');
    expect(listed.agents.map((agent) => agent.id)).toEqual(['general', 'secret', 'floor']);
    expect(listed.agents.find((agent) => agent.id === 'secret')?.allowedRoles).toEqual(['owner']);

    const named = await post(app, '/api/chat/sessions/s-local/message', { message: '看一下库存', agentId: 'secret' }, 'viewer');
    expect(named.status).toBe(200);
    await named.text();
  });

  it('非法角色 id 在提议时拒绝', async () => {
    const app = open();
    delete process.env.ONE_TRUST_ACTOR_HEADER;
    const res = await post(app, '/api/agents/propose', {
      agents: [
        {
          id: 'secret',
          name: '所有者助手',
          description: '',
          systemPrompt: 's',
          tools: [],
          allowedRoles: ['role.keeper'],
        },
      ],
    });
    expect(res.status).toBe(422);
    const body = (await res.json()) as { code: string; message: string };
    expect(body.code).toBe('AGENT_ROLE');
    expect(body.message).toContain('role.keeper');
    expect(await (await app.request('/api/proposals')).json()).toEqual([]);

    const mixed = await post(app, '/api/agents/propose', {
      agents: [
        {
          id: 'secret',
          name: '所有者助手',
          description: '',
          systemPrompt: 's',
          tools: [],
          allowedRoles: ['owner', 'role.keeper'],
        },
      ],
    });
    expect(mixed.status).toBe(422);
    expect(((await mixed.json()) as { code: string }).code).toBe('AGENT_ROLE');
  });
});

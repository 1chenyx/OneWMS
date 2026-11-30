import { afterEach, describe, expect, it } from 'vitest';
import { type LlmProvider, type LlmTurnRequest, type LlmTurnResponse } from '@one/ai';
import { createApp, createAppContext, type AppContext } from '../src/index.js';

/**
 * 平台角色决定模型能看见哪些工具。本机账号闸门在平台模式下是让开的，
 * 所以这份过滤不能靠 module.rbac。
 */

let ctx: AppContext | undefined;

afterEach(() => {
  ctx?.close();
  ctx = undefined;
  delete process.env.ONE_TRUST_ACTOR_HEADER;
});

function scripted(seen: LlmTurnRequest[], group?: string): LlmProvider {
  let loaded = false;
  return {
    async completeTurn(req) {
      if (req.system.includes('记忆提取器')) return { text: '{"save":[],"forget":[]}', toolCalls: [] };
      seen.push(req);
      if (!loaded && group) {
        loaded = true;
        return { text: '', toolCalls: [{ callId: 'load-1', toolId: 'tools.load', args: { group } }] };
      }
      return { text: '好', toolCalls: [] } satisfies LlmTurnResponse;
    },
  };
}

function catalogOf(seen: readonly LlmTurnRequest[]): string {
  return seen[0]?.tools.find((tool) => tool.id === 'tools.load')?.description ?? '';
}

function groupCount(description: string, group: string): number {
  const match = new RegExp(`^- ${group}（(\\d+)）`, 'm').exec(description);
  return match ? Number(match[1]) : 0;
}

/** 目录展开之后，模型能看见的全部工具 id。 */
function visibleToolIds(seen: readonly LlmTurnRequest[]): Set<string> {
  const ids = new Set<string>();
  for (const req of seen) {
    for (const tool of req.tools) {
      if (tool.id !== 'tools.load' && tool.id !== 'ui.ask') ids.add(tool.id);
    }
    for (const message of req.messages) {
      if (message.role !== 'tool-results') continue;
      for (const result of message.results) {
        const payload = result.payload as { toolIds?: unknown };
        if (!Array.isArray(payload.toolIds)) continue;
        for (const id of payload.toolIds) {
          if (typeof id === 'string') ids.add(id);
        }
      }
    }
  }
  return ids;
}

function ask(app: ReturnType<typeof createApp>, agentId: string, role: string) {
  return app.request('/api/chat/sessions/s1/message', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-one-role': role,
      'x-one-user-id': '11111111-1111-4111-8111-111111111111',
      'x-one-node-id': '22222222-2222-4222-8222-222222222222',
    },
    body: JSON.stringify({ message: '看一下库存', agentId }),
  });
}

function open(provider: LlmProvider): ReturnType<typeof createApp> {
  ctx?.close();
  ctx = createAppContext({
    dbPath: ':memory:',
    workspaceId: 'ws-platform-tools',
    provider,
    aiConfig: { baseUrl: 'http://127.0.0.1:11434', model: 'test-model' },
  });
  return createApp(ctx);
}

describe('平台角色过滤对话工具', () => {
  it('只读用户选通用助手时，模型看不到写工具', async () => {
    process.env.ONE_TRUST_ACTOR_HEADER = '1';
    const seen: LlmTurnRequest[] = [];
    const res = await ask(open(scripted(seen, 'sku')), 'general', 'viewer');
    expect(res.status).toBe(200);
    await res.text();
    const ids = visibleToolIds(seen);
    expect(groupCount(catalogOf(seen), 'sku')).toBe(1);
    expect(ids.has('wms.sku.resolve')).toBe(true);
    expect(ids.has('wms.sku.create')).toBe(false);
    expect(seen.some((req) => req.tools.some((tool) => tool.permission === 'write'))).toBe(false);
  });

  it('作业员能看见业务写工具，看不见配置和对接工具', async () => {
    process.env.ONE_TRUST_ACTOR_HEADER = '1';
    const business: LlmTurnRequest[] = [];
    const general = await ask(open(scripted(business, 'sku')), 'general', 'clerk');
    expect(general.status).toBe(200);
    await general.text();
    expect(visibleToolIds(business).has('wms.sku.create')).toBe(true);

    const configSeen: LlmTurnRequest[] = [];
    const config = await ask(open(scripted(configSeen, 'profile')), 'config', 'clerk');
    expect(config.status).toBe(200);
    await config.text();
    expect(visibleToolIds(configSeen).has('profile.propose')).toBe(false);

    const integrationSeen: LlmTurnRequest[] = [];
    const integration = await ask(open(scripted(integrationSeen, 'integration')), 'integration', 'clerk');
    expect(integration.status).toBe(200);
    await integration.text();
    expect(visibleToolIds(integrationSeen).has('integration.propose')).toBe(false);
    expect(visibleToolIds(integrationSeen).has('integration.code.bind')).toBe(false);
  });

  it('管理员的配置助手仍能看见 profile.propose', async () => {
    process.env.ONE_TRUST_ACTOR_HEADER = '1';
    const seen: LlmTurnRequest[] = [];
    const res = await ask(open(scripted(seen, 'profile')), 'config', 'admin');
    expect(res.status).toBe(200);
    await res.text();
    expect(visibleToolIds(seen).has('profile.propose')).toBe(true);
  });
});

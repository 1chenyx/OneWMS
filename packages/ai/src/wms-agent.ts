import type { WmsWorkspace } from '@one/wms';
import { runAgent, streamAgent, type AgentRunResult, type AgentStreamEvent, type AgentTurnResult, type AskReply } from './agent.js';
import type { ContextLength } from './model-history.js';
import { AI_ATTACHMENT_RULE, UI_ASK_DESCRIPTION, UI_ASK_PARAM_DESCRIPTION } from './prompts.js';
import { buildSystemPrompt } from './system-prompt.js';
import { agentToolCatalog, type AgentDefinition } from './agent-defs.js';
import type { AgentMemoryContext, AgentMessage, AgentToolMeta, LlmProvider } from './types.js';
import { IDEMPOTENCY_KEY_PARAM } from '@one/core';

/**
 * WMS 便利工厂：把编排循环、System Prompt、工具总线三件事绑定到一个工作区。
 *
 * 审计语义（DESIGN.md §9.3）：invoke 闭包把 actor 固定为 'ai:{助手id}'——
 * AI 经工具总线的每次操作（含被拒的尝试）都落 oplog，事件即审计日志。
 * 工具元数据取自助手可见清单（handler 不可见，AI 上下文安全）。
 * 停用或已卸载模块的工具仍在总线上，但不进入这份清单。
 *
 * M16 起按 AgentDefinition 装配（多实例）：工具授权按 def.tools 过滤总线、
 * 人设前缀 + 全局纪律后缀、actor 标识助手而非模型——「谁干的」以助手为单位可审计。
 */

/**
 * ui.ask 工具元数据（M12 步骤3）：会话壳专属的「向用户提问」分流工具。
 * 只附加进 stream() 的工具清单——编排层拦截挂起（不进工具总线、不落 oplog）；
 * run()（单轮任务式）不提供：没有挂起等待的通道，附加了也无法履约。
 */
const UI_ASK_TOOL: AgentToolMeta = {
  id: 'ui.ask',
  label: '向用户提问',
  description: UI_ASK_DESCRIPTION,
  parameters: {
    type: 'object',
    properties: {
      question: { type: 'string', description: UI_ASK_PARAM_DESCRIPTION },
    },
    required: ['question'],
  },
  permission: 'read',
};

export interface WmsAgent {
  /** 审计标识：'ai:{助手id}'（oplog actor 字段的取值） */
  readonly actor: string;
  /**
   * 授权工具快照（构造时取自工具总线，不含 ui.ask / tools.load）。
   * 送给模型的常驻是一行摘要；整组完整说明随 tools.load 的结果返回，
   * 不在 tools 数组里原地升级（保持字节稳定，前缀缓存友好）。
   */
  readonly tools: AgentToolMeta[];
  /** 运行一次自然语言任务（单轮任务式；会话管理是前端壳的职责） */
  run(userText: string): Promise<AgentRunResult>;
  /**
   * 流式运行一次自然语言任务（M12 会话化）：接收会话历史、逐事件产出。
   * return 值携带完整 messages，server 会话在 turn-done 后提交历史。
   * 工具清单附加 ui.ask（挂起提问的分流工具），next(reply) 注入用户回答。
   */
  stream(
    userText: string,
    history?: AgentMessage[],
    signal?: AbortSignal,
    contextLength?: ContextLength,
  ): AsyncGenerator<AgentStreamEvent, AgentTurnResult, AskReply>;
}

/** 会话专属工具（如本轮上传的附件）。只挂在 stream，不进工具总线，也不出现在 run()。 */
export interface SessionTool {
  meta: AgentToolMeta;
  invoke(args: Record<string, unknown>, actor: string): Promise<unknown>;
}

/**
 * 轮内时间上下文。拼在本轮用户消息开头而不是放进 system：system 每轮重组，
 * 时间一变整个请求前缀（system + tools + 全部历史）都命不中厂商的前缀缓存；
 * 挪到用户消息最前面，变化的字节只剩新消息本身，之前的上下文全部保持可缓存。
 * 展示侧（气泡、标题）用 stripTimeContext 去掉这一行。
 */
const TIME_LINE = /^当前时间：\S+\n/;

export function withTimeContext(text: string, now: Date = new Date()): string {
  return `当前时间：${now.toISOString()}\n${text}`;
}

export function stripTimeContext(text: string): string {
  return text.replace(TIME_LINE, '');
}

export interface CreateAgentFromDefOptions {
  /** 节点 id（进审计 actor 后缀 @nodeId）——多节点同步时保持通道唯一（M5，§8.5） */
  nodeId?: string;
  /** 编排步数上限（透传 runAgent，默认 20） */
  maxSteps?: number;
  /** 长期记忆上下文（T0 常驻段 + T2 预取全文；调用方从记忆投影现算） */
  memory?: AgentMemoryContext;
  /** 本条消息额外可用的会话工具（附件读写）。run() 不装配。 */
  sessionTools?: readonly SessionTool[];
}

/**
 * 按定义装配一个助手实例（M16）：每条消息现场调用（chat 路由），
 * 定义改动经慢通道确认后下一轮对话即生效（快照新鲜度以消息为粒度）。
 *
 *  - 工具过滤：def.tools ∩ 助手可见清单。授权了但不在场、或模块已停用/卸载的工具静默丢弃。
 *    定义是脏面，旧清单不该炸装配，也不该让模型继续调用已卸模块；
 *  - System Prompt = def.systemPrompt（人设前缀）+ '\n\n' + buildSystemPrompt(ws, memory)
 *    （全局纪律与数据快照后缀——人设可定制，纪律不删减；memory 是
 *    可选的长期上下文注入，AgentMemoryContext 结构化类型不引入包依赖）；
 *  - 'agent:<id>' 委托形态（多 AI 协作）是 v2 预留：v1 装配直接抛错，
 *    不允许静默降级成「工具不存在」。
 */
export function createAgentFromDef(
  ws: WmsWorkspace,
  provider: LlmProvider,
  def: AgentDefinition,
  options: CreateAgentFromDefOptions = {},
): WmsAgent {
  const delegated = def.tools.find((id) => id.startsWith('agent:'));
  if (delegated !== undefined) {
    throw new Error(
      `AGENT_DELEGATION_UNSUPPORTED: 助手 "${def.id}" 的工具 "${delegated}" 是多 AI 委托形态（agent:<id>，v2 预留），v1 不支持装配`,
    );
  }
  const byId = new Map(agentToolCatalog(ws).map((t) => [t.id, t]));
  const tools: AgentToolMeta[] = def.tools.flatMap((id) => {
    const t = byId.get(id);
    return t
      ? [{ id: t.id, label: t.label, description: t.description, parameters: t.parameters, permission: t.permission }]
      : [];
  });

  const base = `ai:${def.id}`;
  const actor = options.nodeId ? `${base}@${options.nodeId}` : base;
  const sessionTools = options.sessionTools ?? [];
  const system = `${def.systemPrompt.trim()}\n\n${buildSystemPrompt(ws, options.memory)}`;
  // 附件规则只跟 stream 走：run() 不挂附件工具，提示里写了也无法履约。
  const streamSystem = sessionTools.some((tool) => tool.meta.id.startsWith('chat.attachment'))
    ? `${system}\n\n${AI_ATTACHMENT_RULE}`
    : system;

  // 幂等键只盖写工具：读工具的结果会进缓存回放，盖了键等于把陈旧数据当新答案
  const writeToolIds = new Set(tools.filter((t) => t.permission === 'write').map((t) => t.id));
  /** 工具执行入口——模型给的 callId 当幂等键，同一次调用重复执行只落一次账 */
  const invoke = (toolId: string, args: Record<string, unknown>, callId?: string) =>
    ws.tools.invoke(
      toolId,
      callId && writeToolIds.has(toolId) ? { ...args, [IDEMPOTENCY_KEY_PARAM]: callId } : args,
      actor,
    );

  return {
    actor,
    tools,
    run: (userText) =>
      runAgent(withTimeContext(userText), {
        provider,
        // 每次任务重组快照——数据新鲜度以任务为粒度
        system,
        tools,
        invoke,
        maxSteps: options.maxSteps,
        // 常驻瘦 schema；整组完整说明随 tools.load 的结果返回
        catalog: true,
      }),
    stream: (userText, history, signal, contextLength) =>
      streamAgent(withTimeContext(userText), {
        provider,
        system: streamSystem,
        signal,
        contextLength,
        // 会话通道附加 ui.ask（分流：编排层拦截挂起，不进工具总线）和本轮附件工具
        tools: [...tools, UI_ASK_TOOL, ...sessionTools.map((tool) => tool.meta)],
        invoke: (toolId, args, callId) => {
          const extra = sessionTools.find((tool) => tool.meta.id === toolId);
          if (extra) return extra.invoke(args, actor); // 会话通道工具不落账，无需幂等键
          return invoke(toolId, args, callId);
        },
        maxSteps: options.maxSteps,
        history,
        catalog: true,
        sessionToolIds: sessionTools.map((tool) => tool.meta.id),
      }),
  };
}

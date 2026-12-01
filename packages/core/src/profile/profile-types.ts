/**
 * Profile 配置 DSL 的纯类型（DESIGN.md §5）。
 *
 * 本文件是基础层：只有类型与空态构造，无运行时逻辑、无 IO。
 * entity / workflowId / moduleId 对内核是不透明键（领域隔离铁律）——
 * 基础流程内容（如 inbound/outbound）由领域包以种子数据注入。
 */

// manifest-types 反向 type-import 本文件的 ProfileFieldType/WorkflowEffect。
// 两边都是 import type（编译期擦除），运行时不存在依赖环——不要改成值导入。
import type { ModuleManifest } from '../modules/manifest-types.js';
import type { WhenExpr } from './when.js';

/** 扩展字段的数据类型（与注册表 FieldDataType 结构一致，独立声明以保持层间独立） */
export type ProfileFieldType = 'string' | 'number' | 'boolean' | 'date' | 'json';

/** §5.2 字段层：实体上的扩展字段（注册表状态的序列化形态） */
export interface FieldExtension {
  /** 实际存储键（private 字段带模块前缀） */
  key: string;
  label: string;
  type: ProfileFieldType;
  /** 软删除语义：false = 隐藏，数据永不物理删除 */
  visible: boolean;
  /**
   * 四档平台角色里谁能在读模型里看见这个扩展字段。
   * 缺省不按角色隐藏。空列不放这个属性。
   */
  visibleTo?: readonly ('viewer' | 'clerk' | 'admin' | 'owner')[];
  /** 创建者（owner），如 'core' 或 'module.expiry' */
  providedBy: string;
}

/** §5.1 schema 段：全部实体及其扩展字段 */
export interface ProfileSchema {
  entities: Record<string, { extensions: FieldExtension[] }>;
}

/** §5.3 流程层：状态 + 转移（when 是旧的模块开关字符串，或封闭的 JSON 条件树） */
export interface WorkflowState {
  id: string;
  label: string;
  /** 贡献来源（模块 contributes）；基础状态无此字段 */
  providedBy?: string;
}

/**
 * 转移上的库存效应（可选）。缺省表示领域按目标状态的约定处理。
 * none = 进入该转移明确不动库存（覆盖约定）。
 */
export type WorkflowEffect = 'increase' | 'decrease' | 'check' | 'none';

export interface WorkflowTransition {
  from: string;
  to: string;
  /** 旧字符串仍是 module.{id}.enabled。新条件是 WhenExpr，不能用 eval。 */
  when?: string | WhenExpr;
  /** 本转移的库存效应；缺省 = 不覆盖领域约定 */
  effect?: WorkflowEffect;
  /** 贡献该转移的模块。卸载时按此摘除，即使两端状态不属于该模块 */
  providedBy?: string;
}

export interface WorkflowDef {
  /** states[0] 为初始态（约定） */
  states: WorkflowState[];
  transitions: WorkflowTransition[];
}

/** §5.4 模块层：开关 + 参数（settings 的 schema 校验由模块 manifest 自带，M6） */
export interface ModuleConfig {
  enabled: boolean;
  version?: string;
  settings?: Record<string, unknown>;
  /**
   * 声明式模块的整份 manifest（B.1）。**只有代码不在场的模块才写这个字段**——
   * 内置模块的 manifest 真相是进程目录（registerManifest），再存一份就是两份真相。
   *
   * 为什么塞进 modules 段而不是新增 PATCH_ROOT：`profile_state` 表恰好三列
   * （workflows/modules/roles），新增根 = 改表结构 + 改 ConfigState + 改重放；
   * 而挂在 `/modules/{id}.manifest` 上，随 config.change 进 oplog，
   * 重启/同步/重放/迁移全部免费获得，一行 DDL 都不用动。
   */
  manifest?: ModuleManifest;
}

/**
 * config 部分的可变状态——profile_state 表的存储形态、
 * 也是 JSON Patch 应用器直接操作的对象。
 * schema.entities 不在其中（实时聚合自字段注册表）。
 */
export interface ConfigState {
  workflows: Record<string, WorkflowDef>;
  modules: Record<string, ModuleConfig>;
  /** v1 恒为空对象（§5.1 预留 key，向前兼容规则） */
  roles: Record<string, never>;
}

/** §5.1 Profile 全量快照（聚合视图：schema ← 注册表，其余 ← config.change 投影） */
export interface ProfileSnapshot {
  workspaceId: string;
  /** profileVersion：config.change 的计数，严格 +1 成链（§8.4） */
  version: number;
  schema: ProfileSchema;
  workflows: ConfigState['workflows'];
  modules: ConfigState['modules'];
  roles: ConfigState['roles'];
}

/** JSON Patch 操作（RFC 6902 子集：add / replace / remove） */
export type PatchOp =
  | { op: 'add'; path: string; value: unknown }
  | { op: 'replace'; path: string; value: unknown }
  | { op: 'remove'; path: string };

/** patch 允许触碰的路径根（语法关白名单；roles 冻结由语义关拒绝） */
export const PATCH_ROOTS = ['/schema', '/workflows', '/modules', '/roles'] as const;

/** 空的 config 状态（version 0 的基线） */
export function emptyConfigState(): ConfigState {
  return { workflows: {}, modules: {}, roles: {} };
}

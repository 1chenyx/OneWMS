import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { migrate } from './db/migrations.js';
import { OplogStore } from './oplog/oplog-store.js';
import { FieldRegistry } from './registry/field-registry.js';
import { ProfileService } from './profile/profile-service.js';
import { ProposalStore } from './profile/proposal-store.js';
import { createProfileProposeTool } from './profile/propose-tool.js';
import { createProfileQueryTools } from './profile/query-tools.js';
import { createOplogQueryTool } from './oplog/oplog-query-tool.js';
import { ToolBus } from './bus/tool-bus.js';
import { SyncService } from './sync/sync-service.js';
import { ModuleRegistry } from './modules/module-registry.js';
import { MigrationService } from './migration/migration-service.js';
import { WorkspaceFacade } from './workspace/workspace.js';
import { DynStore } from './dyn/dyn-store.js';
import { syncDynTools } from './dyn/dyn-tools.js';

/**
 * OneCore —— 领域无关内核入口（进程生命周期 + workspace 工厂）。
 *
 * 职责边界（ARCHITECTURE.md）：本类只管生命周期（open/close/nodeId），
 * 能力组合在 WorkspaceFacade，能力实现在服务层。
 *
 * 分包纪律（§13.5 / 平台化路径）：本包不 import 任何领域代码，
 * 内核代码不出现仓储词汇（SKU/库存/出入库）——它们属于 @one/wms 领域包。
 */
export class OneCore {
  readonly nodeId: string;
  /** 节点间同步编排（进程级，M5）：hello/events 端点与幂等摄入的数据源 */
  readonly sync: SyncService;
  /** 迁移包导出/导入（进程级，M7）：全量事件包 + 幂等摄入 */
  readonly migration: MigrationService;
  /** 模块生命周期编排（进程级，M6）：manifest 目录 + 安装/卸载管线 */
  readonly #modules: ModuleRegistry;
  /**
   * 动态记录存储（进程级，B.2）：声明式实体的 dyn_records/dyn_index 投影。
   * 游标是进程内状态，所以实例唯一、由核心持有，workspace 门面只拿引用。
   */
  readonly #dyn: DynStore;
  readonly #db: Database.Database;
  readonly #oplog: OplogStore;
  readonly #registry: FieldRegistry;
  readonly #profile: ProfileService;
  readonly #bus = new ToolBus();
  /**
   * 提议登记（B.1）：ProfileService 与 ModuleRegistry 共享同一实例，
   * 于是「配置补丁提议」和「声明式模块注册提议」落在同一个待确认队列里，
   * 前端一处看到全部，confirm 按 kind 分派（见 WorkspaceFacade）。
   */
  readonly #proposals = new ProposalStore();

  private constructor(db: Database.Database, nodeId: string) {
    this.#db = db;
    this.nodeId = nodeId;
    this.#oplog = new OplogStore(db);
    this.#registry = new FieldRegistry(db, this.#oplog);
    this.#profile = new ProfileService(db, this.#oplog, this.#registry, this.#proposals);
    // B.2 记录存储先于 ModuleRegistry 构造：它的 schema 来源是闭包
    // （惰性求值 this.#modules，取用发生在安装/读写时，彼时注册表已就位）——
    // 依赖经闭包 + Port 双向反转，两个服务互不 import 实现。
    const dyn = new DynStore(db, this.#oplog, nodeId, (workspaceId) =>
      this.#modules.installedDynRecords(workspaceId),
    );
    this.#dyn = dyn;
    this.#modules = new ModuleRegistry(
      nodeId,
      this.#oplog,
      this.#registry,
      this.#profile,
      this.#bus,
      this.#proposals,
      dyn,
      // B.4：装完含声明式实体的模块，立刻按当前 workspace 的 manifest 重挂 AI 工具。
      // 闭包里引用 this.#modules 是安全的（与上面 DynStore 的 records 闭包同理）：
      // 它只在 install 成功后才被调用，那时构造早已完成。
      (workspaceId) => syncDynTools(this.#bus, dyn, this.#modules.installedDynRecords(workspaceId)),
    );
    this.#profile.useModuleCatalog((id) => this.#modules.getManifest(id));
    this.sync = new SyncService(nodeId, this.#oplog, this.#profile);
    this.migration = new MigrationService(nodeId, this.#oplog, this.#profile);
    // 慢通道工具（M4）：AI 提议配置变更的唯一入口；confirm/reject 不注册——
    // 人工确认权不可委托给 AI（§4.1）
    this.#bus.register(createProfileProposeTool(this.#profile));
    // 项目实况只读查询：流程、功能模块、可配置字段。改配置仍只走 propose。
    for (const tool of createProfileQueryTools(this.#profile, this.#modules, this.#registry)) {
      this.#bus.register(tool);
    }
    // 审计账本只读查询（core.oplog.query）：事件真相面向 AI 的分页出口
    this.#bus.register(createOplogQueryTool(this.#oplog));
  }

  /** 打开（或创建）一个内核实例。path 可为文件路径或 ':memory:'。 */
  static open(path: string): OneCore {
    const db = new Database(path);
    try {
      db.pragma('journal_mode = WAL');
      migrate(db);
      return new OneCore(db, ensureNodeId(db));
    } catch (err) {
      // 版本闸门（表结构过新/过旧）在这里抛错。连接必须关掉：漏出去的话
      // Windows 会一直锁着文件，宿主连「提示用户后恢复备份」都做不到。
      db.close();
      throw err;
    }
  }

  /**
   * 获取工作区门面——内核 API 以工作区为第一参数的纪律落点（§13.5 口子 2）。
   * 未来 SaaS 多工作区 = 同一进程持有多个 facade。
   */
  workspace(workspaceId: string): WorkspaceFacade {
    if (!workspaceId || typeof workspaceId !== 'string') {
      throw new Error('workspaceId 不能为空');
    }
    return new WorkspaceFacade(
      workspaceId,
      this.nodeId,
      this.#db,
      this.#oplog,
      this.#registry,
      this.#bus,
      this.#profile,
      this.#modules,
      this.#dyn,
    );
  }

  /**
   * 领域装配口（§13.5 平台化口子 1）：数据库句柄。
   * 仅供领域包（@one/wms 等）装配期建领域表、持有投影——
   * 应用代码与 AI 工具不得触碰（工具只能经 ToolContext.appendEvent 写数据）。
   */
  exposeDb(): Database.Database {
    return this.#db;
  }

  /**
   * 领域装配口：工具总线。领域包用它注册领域工具（wms.* 命名空间）。
   */
  exposeToolBus(): ToolBus {
    return this.#bus;
  }

  /**
   * 领域装配口（M6）：模块注册服务。领域包用它注册 manifest 声明面
   * （registerManifest——「代码在场」的目录）；安装/卸载经 workspace().modules 视图。
   */
  exposeModuleRegistry(): ModuleRegistry {
    return this.#modules;
  }

  close(): void {
    this.#db.close();
  }

  /**
   * 运行时元数据读取（meta 表）——node_id 与升级闸门的 app_version 打戳住在这里。
   * 键不存在返回 null；不做命名空间校验（调用方自管前缀）。
   */
  getMeta(key: string): string | null {
    const row = this.#db
      .prepare<unknown[], { value: string }>(`SELECT value FROM meta WHERE key = ?`)
      .get(key);
    return row?.value ?? null;
  }

  /** 运行时元数据写入（UPSERT）。仅宿主装配期使用——业务数据一律走事件账本。 */
  setMeta(key: string, value: string): void {
    this.#db
      .prepare(
        `INSERT INTO meta (key, value) VALUES (?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      )
      .run(key, value);
  }
}

function ensureNodeId(db: Database.Database): string {
  const row = db
    .prepare<unknown[], { value: string }>(`SELECT value FROM meta WHERE key = 'node_id'`)
    .get();
  if (row) return row.value;
  const nodeId = `node-${randomUUID().slice(0, 8)}`;
  db.prepare(`INSERT INTO meta (key, value) VALUES ('node_id', ?)`).run(nodeId);
  return nodeId;
}

import { createApp, createAppContext } from '../src/index.js';

/** 域路径合同的一行。只有 method 和 path，不含 handler。 */
export interface DomainPath {
  readonly method: string;
  readonly path: string;
}

/**
 * 从 createApp 的 Hono `app.routes` 抽出域 API 路径，按 method、path 排序。
 *
 * 不收 path 不以 /api 开头的登记。ALL 的 * 是代理和鉴权中间件（登记两次）。
 * GET 的 * 只在 packages/app/dist/index.html 存在时由 mountStatic 挂上，
 * 随构建产物有无而变，写进合同会让同一份路由在 CI 和本机对不上。
 */
export function listDomainPaths(): DomainPath[] {
  const ctx = createAppContext({ dbPath: ':memory:', workspaceId: 'ws-domain-paths' });
  try {
    const app = createApp(ctx);
    const rows: DomainPath[] = [];
    const seen = new Set<string>();
    for (const route of app.routes) {
      if (route.path !== '/api' && !route.path.startsWith('/api/')) continue;
      const key = `${route.method} ${route.path}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({ method: route.method, path: route.path });
    }
    rows.sort((a, b) => {
      if (a.method < b.method) return -1;
      if (a.method > b.method) return 1;
      if (a.path < b.path) return -1;
      if (a.path > b.path) return 1;
      return 0;
    });
    return rows;
  } finally {
    ctx.close();
  }
}

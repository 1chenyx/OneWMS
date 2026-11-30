import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { listDomainPaths, type DomainPath } from './domain-paths.js';

/** 提交的生成物。手改这里而不改路由，下面的比对会失败。 */
const committedPath = fileURLToPath(new URL('../../../docs/openapi/domain.paths.json', import.meta.url));

function readCommitted(): unknown {
  return JSON.parse(readFileSync(committedPath, 'utf8')) as unknown;
}

describe('域 OpenAPI 路径合同', () => {
  it('重新生成的 app.routes 与 docs/openapi/domain.paths.json 一致', () => {
    const actual = listDomainPaths();
    const committed = readCommitted();
    expect(committed).toEqual(actual);
    expect(actual.some((row) => row.path === '/api/sync' || row.path.startsWith('/api/sync/'))).toBe(true);
    expect(actual.some((row) => row.path === '/api/backups' || row.path.startsWith('/api/backups/'))).toBe(true);
    expect(Array.isArray(committed)).toBe(true);
    for (const row of committed as DomainPath[]) {
      expect(Object.keys(row).sort()).toEqual(['method', 'path']);
    }
  });
});

import { Hono } from 'hono';
import { findTemplate, listTemplates } from '../templates/catalog.js';

/**
 * 局域网模板目录。平台模式在这之前就把 /api 代理走了，到不了这里。
 * 清单不带正文。下载单份才带回可以应用的文档。
 */
export function templateRoutes(): Hono {
  return new Hono()
    .get('/', (c) => c.json({ templates: listTemplates() }))
    .get('/:id', (c) => {
      const row = findTemplate(c.req.param('id'));
      if (!row) return c.json({ code: 'TEMPLATE_NOT_FOUND', message: '没有这个模板' }, 404);
      return c.json({
        template: {
          id: row.id,
          name: row.name,
          summary: row.summary,
          version: row.version,
          document: row.document,
        },
      });
    });
}

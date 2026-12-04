import type { TemplateDetail, TemplateSummary } from '../lib/warehouse-template';
import { request } from './request';

/**
 * 模板目录。清单不带正文。下载单份才带回可以应用的文档。
 * 局域网读本机自带的官方模板。平台模式把这个路径转到平台，登录令牌跟着走。
 */
export const templatesApi = {
  templates: () => request<{ templates: TemplateSummary[] }>('/api/templates'),
  template: (id: string) =>
    request<{ template: TemplateDetail }>(`/api/templates/${encodeURIComponent(id)}`),
};

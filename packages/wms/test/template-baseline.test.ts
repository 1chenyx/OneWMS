import { describe, expect, it } from 'vitest';
import { OneCore } from '@one/core';
import { WmsDomain, installedModuleSettings } from '../src/index.js';

/**
 * 模板基线必须和真正装进工作区的模块、参数缺省是同一份。
 * 少记一个模块时，应用模板会把它关掉。
 */

describe('模板模块基线', () => {
  it('和新建工作区装上的模块、参数缺省一致', () => {
    const core = OneCore.open(':memory:');
    try {
      const ws = WmsDomain.attach(core).workspace('ws-template-baseline');
      const baseline = installedModuleSettings();
      const modules = ws.profile.getSnapshot().modules;
      expect(Object.keys(modules).sort()).toEqual(Object.keys(baseline).sort());
      for (const [id, settings] of Object.entries(baseline)) {
        expect(modules[id]?.settings).toEqual(settings);
      }
      expect(modules['module.owner']?.enabled).toBe(false);
      expect(modules['module.rbac']?.enabled).toBe(false);
      expect(modules['module.qc']?.enabled).toBe(true);
    } finally {
      core.close();
    }
  });
});

import type { ModuleManifest, ToolDefinition } from '@one/core';
import { asnManifest } from './asn-manifest.js';
import { batchpickManifest } from './batchpick-manifest.js';
import { carrierManifest } from './carrier-manifest.js';
import { gs1Manifest } from './gs1-manifest.js';
import { loadManifest } from './load-manifest.js';
import { lpnManifest } from './lpn-manifest.js';
import { ownerManifest } from './owner-manifest.js';
import { packManifest } from './pack-manifest.js';
import { packagingManifest } from './packaging-manifest.js';
import { partialManifest } from './partial-manifest.js';
import { pickingManifest } from './picking-manifest.js';
import { priceManifest } from './price-manifest.js';
import { putawayManifest } from './putaway-manifest.js';
import { qcManifest } from './qc-manifest.js';
import { rbacManifest } from './rbac-manifest.js';
import { releaseManifest } from './release-manifest.js';
import { replenishManifest } from './replenish-manifest.js';
import { reportManifest } from './report-manifest.js';
import { reservationManifest } from './reservation-manifest.js';
import { returnManifest } from './return-manifest.js';
import { reversalManifest } from './reversal-manifest.js';
import { reviewManifest } from './review-manifest.js';
import { scenarioManifest } from './scenario-manifest.js';
import { serialManifest } from './serial-manifest.js';
import { warehouseManifest } from './warehouse-manifest.js';
import { waveManifest } from './wave-manifest.js';
import { wmsManifest } from './wms-manifest.js';
import { zoneManifest } from './zone-manifest.js';

const NONE: ToolDefinition[] = [];

/**
 * 工作区实际装上的模块，以及安装时写入的参数缺省。
 * 名单和 WmsWorkspace 构造里的安装顺序一致：先 core.wms，再默认打开的可选模块，最后默认关掉的多货主和用户与角色。
 * 模板市场用这份缺省当整份配置的底，再按场景改开关和少数参数。
 * 这里没列出的模块（成本、月台等）当前不会装进工作区。
 */
export function installedModuleSettings(): Record<string, Record<string, unknown>> {
  const manifests = [
    wmsManifest(NONE),
    putawayManifest(NONE),
    reversalManifest(),
    partialManifest(),
    reservationManifest(),
    returnManifest(),
    asnManifest(),
    replenishManifest(NONE),
    warehouseManifest(NONE),
    zoneManifest(NONE),
    serialManifest(NONE),
    lpnManifest(NONE),
    pickingManifest(),
    qcManifest(),
    waveManifest(),
    packManifest(),
    loadManifest(),
    reviewManifest(),
    reportManifest(NONE),
    scenarioManifest(),
    priceManifest(),
    carrierManifest(NONE),
    releaseManifest(NONE),
    gs1Manifest(NONE),
    packagingManifest(NONE),
    batchpickManifest(),
    ownerManifest(NONE),
    rbacManifest(),
  ];
  const settings: Record<string, Record<string, unknown>> = {};
  for (const manifest of manifests) {
    if (settings[manifest.id]) throw new Error(`模块重复: ${manifest.id}`);
    settings[manifest.id] = defaultsOf(manifest);
  }
  return settings;
}

function defaultsOf(manifest: ModuleManifest): Record<string, unknown> {
  const settings: Record<string, unknown> = {};
  for (const [key, prop] of Object.entries(manifest.settings?.schema.properties ?? {})) {
    if (prop.default !== undefined) settings[key] = prop.default;
  }
  return settings;
}

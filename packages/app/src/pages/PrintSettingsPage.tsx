import { useEffect, useMemo, useRef, useState } from 'react';
import { PrinterOutlined } from '@ant-design/icons';
import { Alert, App as AntApp, Button, Card, Checkbox, InputNumber, Select, Space, Typography } from 'antd';
import { useLocations, useLpns, useProfileCatalog, useProfileSnapshot, useSkus } from '../api/hooks';
import { skuLabel } from '../api/client';
import type { Location, LpnRow, Sku } from '../api/client';
import PageHeader from '../components/PageHeader';
import { LabelSheet } from '../components/print-template-view';
import { PrintDesigner } from '../components/print-designer';
import {
  KIND_LABEL,
  PRINT_KINDS,
  defaultTemplate,
  isLabelKind,
  readTemplates,
  sameTemplate,
  templateChangeText,
  templatesToStore,
  type PrintDoc,
  type PrintKind,
  type PrintTemplate,
} from '../lib/print-template';
import ChangeConfirm from './ChangeConfirm';
import { usePrintTemplateReview } from './use-print-template-review';

/**
 * 打印设置。纸面编辑器里定字段和位置，保存走确认。
 * 没改过的种类继续用内置版式。标签在这一页选条目打印，打的是屏幕上这份。
 */

const PAGE_STYLE = `
.print-settings {
  display: flex;
  flex-direction: column;
  gap: 16px;
  flex: 1;
  min-height: 0;
  overflow: auto;
}
.print-settings-body {
  display: grid;
  grid-template-columns: 148px minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}
.print-kind-group {
  margin: 10px 0 4px;
  color: rgba(0, 0, 0, 0.45);
  font-size: 12px;
}
.print-kind-group:first-child { margin-top: 0; }
.print-kind-list { display: flex; flex-direction: column; gap: 6px; }
.print-designer { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.print-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  padding: 8px 10px;
  background: #fff;
  border: 1px solid rgba(23, 23, 23, 0.08);
  border-radius: 8px;
}
.print-tool-group { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.print-tool-label { color: #737373; font-size: 12px; }
.print-tool-sep { width: 1px; align-self: stretch; min-height: 18px; background: rgba(23, 23, 23, 0.12); }
.print-zoom { min-width: 40px; text-align: center; font-variant-numeric: tabular-nums; font-size: 12px; color: #525252; }
.print-designer-body {
  display: grid;
  grid-template-columns: 176px minmax(280px, 1fr) 300px;
  gap: 12px;
  align-items: start;
  min-height: 560px;
}
.print-palette {
  display: flex;
  flex-direction: column;
  gap: 4px;
  overflow: auto;
  max-height: calc(100vh - 220px);
  padding-right: 2px;
}
.print-side-label { margin-top: 8px; color: #737373; font-size: 12px; }
.print-palette .print-side-label:first-child { margin-top: 0; }
.print-side-hint { color: #a3a3a3; font-size: 11px; margin: 0 0 4px; }
.print-tool {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  text-align: left;
  border: 1px solid transparent;
  background: transparent;
  border-radius: 6px;
  padding: 4px 6px;
  cursor: grab;
  color: inherit;
  font: inherit;
  font-size: 13px;
}
.print-tool:hover { background: #f4f4f5; }
.print-tool:active { cursor: grabbing; }
.print-tool:disabled { opacity: 0.4; cursor: not-allowed; }
.print-tool-mark {
  width: 22px;
  height: 22px;
  flex: none;
  display: grid;
  place-items: center;
  border: 1px solid rgba(23, 23, 23, 0.14);
  border-radius: 4px;
  background: #fff;
  font-size: 11px;
  color: #525252;
}
.print-tool.is-used .print-tool-mark { box-shadow: inset 3px 0 0 #e6b325; }
.print-tool-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.print-stage { display: flex; flex-direction: column; min-width: 0; gap: 6px; }
.print-desk {
  overflow: auto;
  background: #e4e4e7;
  border: 1px solid rgba(23, 23, 23, 0.08);
  border-radius: 8px;
  padding: 16px;
  min-height: 560px;
  max-height: calc(100vh - 260px);
}
.print-frame { position: relative; }
.print-frame.is-drop .print-sheet-host { outline: 1px dashed #e6b325; outline-offset: 4px; }
.print-ruler-corner {
  position: absolute;
  left: 0;
  top: 0;
  width: 26px;
  height: 26px;
  background: #f4f4f5;
  border-right: 1px solid rgba(23, 23, 23, 0.14);
  border-bottom: 1px solid rgba(23, 23, 23, 0.14);
  z-index: 1;
}
.print-ruler {
  position: absolute;
  background: #fafafa;
  color: #737373;
  font-size: 9px;
  line-height: 1;
  user-select: none;
  overflow: hidden;
}
.print-ruler-x { top: 0; height: 26px; border-bottom: 1px solid rgba(23, 23, 23, 0.14); }
.print-ruler-y { left: 0; width: 26px; border-right: 1px solid rgba(23, 23, 23, 0.14); }
.print-tick { position: absolute; }
.print-tick-x { top: 2px; height: 24px; transform: translateX(-50%); }
.print-tick-x::after {
  content: '';
  position: absolute;
  left: 0;
  bottom: 0;
  width: 1px;
  height: 6px;
  background: rgba(23, 23, 23, 0.35);
}
.print-tick-y { left: 0; width: 26px; transform: translateY(-50%); text-align: right; padding-right: 4px; box-sizing: border-box; }
.print-tick-y::after {
  content: '';
  position: absolute;
  right: 0;
  top: 50%;
  width: 6px;
  height: 1px;
  background: rgba(23, 23, 23, 0.35);
}
.print-sheet-host:focus { outline: none; }
.print-block { box-shadow: inset 0 0 0 1px rgba(23, 23, 23, 0.2); }
.print-block:hover { box-shadow: inset 0 0 0 1px rgba(23, 23, 23, 0.45); }
.print-block.is-selected {
  z-index: 2;
  background: rgba(230, 179, 37, 0.14);
  box-shadow: inset 0 0 0 1.5px #e6b325;
}
.print-designer .moveable-line { background: #e6b325 !important; }
.print-designer .moveable-control {
  width: 7px !important;
  height: 7px !important;
  margin-top: -4px !important;
  margin-left: -4px !important;
  border-radius: 0 !important;
  border: 1px solid #171717 !important;
  background: #fff !important;
}
.print-status {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  font-size: 12px;
  color: #525252;
}
.print-props {
  overflow: auto;
  max-height: calc(100vh - 220px);
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-right: 2px;
}
.print-inspector-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.print-inspector-kicker { color: #737373; font-size: 12px; }
.print-align { display: flex; flex-wrap: wrap; gap: 4px; }
.print-geom { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.print-geom-field { display: flex; flex-direction: column; gap: 2px; min-width: 0; color: #737373; font-size: 12px; }
.print-col-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.print-col-list { display: flex; flex-direction: column; gap: 6px; }
.print-col {
  border: 1px solid #f0f0f0;
  border-radius: 6px;
  padding: 6px 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  background: #fafafa;
}
.print-col.is-over { border-color: #e6b325; }
.print-col-line { display: flex; align-items: center; gap: 6px; min-width: 0; }
.print-col-line .ant-input { flex: 1; min-width: 0; }
.print-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
@media (max-width: 1100px) {
  .print-settings-body { grid-template-columns: 1fr; }
  .print-designer-body { grid-template-columns: 1fr; }
}
`;

const LABEL_PRINT_CSS = `
@media print {
  @page { margin: 6mm; }
  body * { visibility: hidden !important; }
  #label-print-area, #label-print-area * { visibility: visible !important; }
  #label-print-area { position: absolute !important; left: 0; top: 0; width: 100%; }
  #label-print-area .label-cell { border: none !important; page-break-inside: avoid; break-inside: avoid; }
}
`;

const GROUPS: { title: string; kinds: PrintKind[] }[] = [
  { title: '入库', kinds: ['order.in', 'order.asn', 'order.return.in'] },
  { title: '出库', kinds: ['order.out', 'order.return.out', 'picking', 'wave'] },
  { title: '库存', kinds: ['stocktake', 'transfer', 'scrap'] },
  { title: '标签', kinds: ['label.sku', 'label.location', 'label.lpn'] },
];

interface LabelItem {
  key: string;
  value: string;
  code: string;
  title: string;
  unit: string;
  warehouse: string;
  lineCount: string;
  hint: string;
}

function labelDoc(item: LabelItem): PrintDoc {
  return {
    fields: {
      value: item.value,
      code: item.code,
      title: item.title,
      unit: item.unit,
      warehouse: item.warehouse,
      lineCount: item.lineCount,
    },
    lines: [],
    totals: {},
  };
}

function printPatch(settings: Record<string, unknown> | undefined, value: Record<string, PrintTemplate>) {
  if (!settings) {
    return [{ op: 'add' as const, path: '/modules/core.wms/settings', value: { printTemplates: value } }];
  }
  const op = settings.printTemplates === undefined ? ('add' as const) : ('replace' as const);
  return [{ op, path: '/modules/core.wms/settings/printTemplates', value }];
}

function skuItems(skus: Sku[], onlyWithBarcode: boolean): LabelItem[] {
  const list = onlyWithBarcode ? skus.filter((sku) => sku.barcode) : skus;
  return list.map((sku) => ({
    key: sku.skuCode,
    value: sku.barcode?.trim() ? sku.barcode.trim() : sku.skuCode,
    code: sku.skuCode,
    title: skuLabel(sku),
    unit: sku.unit ?? '',
    warehouse: '',
    lineCount: '',
    hint: sku.barcode ? `条码 ${sku.barcode}` : '无条码，用编码',
  }));
}

function locationItems(rows: Location[]): LabelItem[] {
  return rows.map((row) => ({
    key: row.locationCode,
    value: row.locationCode,
    code: row.locationCode,
    title: row.name,
    unit: '',
    warehouse: row.warehouseCode ?? '',
    lineCount: '',
    hint: row.warehouseCode ? `仓库 ${row.warehouseCode}` : '',
  }));
}

function lpnItems(rows: LpnRow[]): LabelItem[] {
  return rows.map((row) => ({
    key: row.lpnCode,
    value: row.lpnCode,
    code: row.lpnCode,
    title: `库位 ${row.locationCode}`,
    unit: '',
    warehouse: '',
    lineCount: String(row.lineCount),
    hint: `${row.lineCount} 行`,
  }));
}

export default function PrintSettingsPage() {
  const { message } = AntApp.useApp();
  const snapshot = useProfileSnapshot();
  const catalog = useProfileCatalog();
  const review = usePrintTemplateReview();
  const skus = useSkus();
  const locations = useLocations();
  const lpns = useLpns();
  const settings = snapshot.data?.modules['core.wms']?.settings;
  const saved = useMemo(() => readTemplates(settings), [settings]);
  const [edits, setEdits] = useState<Partial<Record<PrintKind, PrintTemplate>>>({});
  const [kind, setKind] = useState<PrintKind>('order.in');
  const seenGen = useRef(review.generation);
  if (seenGen.current !== review.generation) {
    seenGen.current = review.generation;
    setEdits({});
  }
  const shown = { ...saved, ...edits };
  const template = shown[kind];
  const locked = review.busy;
  const dirty = PRINT_KINDS.filter((item) => !sameTemplate(shown[item], saved[item]));
  const nameOf = (id: string) => catalog.data?.modules.find((item) => item.id === id)?.name ?? id;

  const update = (next: PrintTemplate) => {
    if (locked) return;
    setEdits((current) => ({ ...current, [kind]: next }));
  };

  const save = () => {
    if (dirty.length === 0 || locked || !snapshot.data?.modules['core.wms']) return;
    const value = templatesToStore(shown);
    const bits = dirty.map((item) => `${KIND_LABEL[item]}：${templateChangeText(saved[item], shown[item])}`);
    void review.start({
      text: `${bits.join('。')}。确认后，之后的打印按这些版式出。`,
      note: dirty.map((item) => KIND_LABEL[item]).join('、'),
      patch: printPatch(settings, value),
    });
  };

  return (
    <div className="print-settings">
      <style>{PAGE_STYLE}</style>
      <PageHeader
        title="打印设置"
        subtitle="把字段拖到纸上排位置。保存并确认后，入库、出库、拣货才按新版式打。"
      />
      {snapshot.isError ? (
        <Alert type="error" showIcon message="读不到打印设置" />
      ) : snapshot.isLoading || !snapshot.data ? (
        <Card loading />
      ) : (
        <div className="print-settings-body">
          <div>
            {GROUPS.map((group) => (
              <div key={group.title}>
                <div className="print-kind-group">{group.title}</div>
                <div className="print-kind-list">
                  {group.kinds.map((item) => (
                    <Button
                      key={item}
                      block
                      type={item === kind ? 'primary' : 'default'}
                      aria-pressed={item === kind}
                      onClick={() => setKind(item)}
                    >
                      {KIND_LABEL[item]}
                      {dirty.includes(item) ? <span aria-hidden="true"> ·</span> : null}
                    </Button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
            <PrintDesigner key={`${kind}-${review.generation}`} template={template} locked={locked} onChange={update} />
            {isLabelKind(kind) ? (
              <LabelPrintCard
                kind={kind}
                template={template}
                skus={skus.data ?? []}
                locations={locations.data ?? []}
                lpns={lpns.data ?? []}
                loading={kind === 'label.sku' ? skus.isLoading : kind === 'label.location' ? locations.isLoading : lpns.isLoading}
                onPrintEmpty={() => message.warning('先选要打印的条目')}
              />
            ) : null}
            <div className="print-actions">
              <Button disabled={locked || sameTemplate(template, defaultTemplate(kind))} onClick={() => update(defaultTemplate(kind))}>
                恢复这份默认
              </Button>
              <Button type="primary" disabled={dirty.length === 0 || locked || !snapshot.data.modules['core.wms']} onClick={save}>
                保存
              </Button>
            </div>
            {review.pending ? (
              <ChangeConfirm
                text={review.pending.text}
                report={review.pending.report}
                confirming={review.confirming}
                onDismiss={review.dismiss}
                onApply={() => void review.apply()}
                nameOf={nameOf}
              />
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

function LabelPrintCard({
  kind,
  template,
  skus,
  locations,
  lpns,
  loading,
  onPrintEmpty,
}: {
  kind: PrintKind;
  template: PrintTemplate;
  skus: Sku[];
  locations: Location[];
  lpns: LpnRow[];
  loading: boolean;
  onPrintEmpty: () => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [copies, setCopies] = useState(1);
  const [onlyWithBarcode, setOnlyWithBarcode] = useState(false);
  useEffect(() => {
    setSelected([]);
  }, [kind]);

  const items = useMemo(() => {
    if (kind === 'label.location') return locationItems(locations);
    if (kind === 'label.lpn') return lpnItems(lpns);
    return skuItems(skus, onlyWithBarcode);
  }, [kind, skus, locations, lpns, onlyWithBarcode]);

  const sheet = useMemo(() => {
    const byKey = new Map(items.map((item) => [item.key, item] as const));
    const out: LabelItem[] = [];
    const count = Math.min(Math.max(copies, 1), 999);
    for (const key of selected) {
      const item = byKey.get(key);
      if (!item) continue;
      for (let i = 0; i < count; i += 1) out.push({ ...item, key: `${key}#${i}` });
    }
    return out;
  }, [selected, items, copies]);

  const placeholder = kind === 'label.sku' ? '选择 SKU（可多选、可搜索）' : kind === 'label.location' ? '选择库位（可多选、可搜索）' : '选择托盘（可多选、可搜索）';

  const doPrint = () => {
    if (sheet.length === 0) {
      onPrintEmpty();
      return;
    }
    window.setTimeout(() => window.print(), 60);
  };

  return (
    <Card
      size="small"
      title="打印标签"
      extra={
        <Button type="primary" icon={<PrinterOutlined />} disabled={sheet.length === 0} onClick={doPrint}>
          打印 {sheet.length > 0 ? `${sheet.length} 张` : ''}
        </Button>
      }
    >
      <Space direction="vertical" size={12} style={{ width: '100%' }}>
        <Space wrap size={8}>
          <Select
            mode="multiple"
            showSearch
            optionFilterProp="label"
            aria-label="打印条目"
            placeholder={placeholder}
            style={{ minWidth: 320, maxWidth: '100%' }}
            value={selected}
            onChange={setSelected}
            options={items.map((item) => ({
              value: item.key,
              label: item.hint ? `${item.code} · ${item.title}（${item.hint}）` : `${item.code} · ${item.title}`,
            }))}
            loading={loading}
            maxTagCount="responsive"
            allowClear
          />
          <Button size="small" onClick={() => setSelected(items.map((item) => item.key))}>
            全选当前列表
          </Button>
          {kind === 'label.sku' ? (
            <Checkbox checked={onlyWithBarcode} onChange={(event) => setOnlyWithBarcode(event.target.checked)}>
              只看有条码的
            </Checkbox>
          ) : null}
          <Space size={6}>
            <Typography.Text type="secondary">每个</Typography.Text>
            <InputNumber
              aria-label="打印份数"
              min={1}
              max={999}
              precision={0}
              value={copies}
              onChange={(next) => {
                if (typeof next === 'number') setCopies(next);
              }}
              style={{ width: 72 }}
            />
            <Typography.Text type="secondary">份</Typography.Text>
          </Space>
        </Space>
        <Typography.Text type="secondary">打印对话框里缩放要选「实际大小 / 100%」，标签尺寸才是 1:1。</Typography.Text>
        {sheet.length > 0 ? (
          <>
            <div id="label-print-area">
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${template.columns}, ${template.paper.widthMm}mm)`,
                  gap: 0,
                }}
              >
                {sheet.map((item) => (
                  <LabelSheet key={item.key} template={template} doc={labelDoc(item)} />
                ))}
              </div>
            </div>
            <style>{LABEL_PRINT_CSS}</style>
          </>
        ) : (
          <Typography.Text type="secondary">还没有选条目</Typography.Text>
        )}
      </Space>
    </Card>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { PrinterOutlined } from '@ant-design/icons';
import {
  Alert,
  App as AntApp,
  Button,
  Card,
  Checkbox,
  Input,
  InputNumber,
  Radio,
  Select,
  Space,
  Switch,
  Typography,
} from 'antd';
import { useLocations, useLpns, useProfileCatalog, useProfileSnapshot, useSkus } from '../api/hooks';
import { skuLabel } from '../api/client';
import type { Location, LpnRow, Sku } from '../api/client';
import PageHeader from '../components/PageHeader';
import ChangeConfirm from './ChangeConfirm';
import { DocumentSheet, LabelSheet } from '../components/print-template-view';
import {
  KIND_LABEL,
  PAPER_PRESETS,
  PRINT_KINDS,
  defaultTemplate,
  fieldById,
  fieldsOf,
  isLabelKind,
  moveBlock,
  moveColumn,
  newBarcodeBlock,
  newSpacer,
  newStaticBlock,
  newTableBlock,
  newTextBlock,
  nextUnusedDocField,
  paperPresetKey,
  readTemplates,
  removeBlock,
  sameTemplate,
  sampleDoc,
  templateChangeText,
  templatesToStore,
  toggleColumn,
  type Align,
  type BarcodeBlock,
  type PrintBlock,
  type PrintDoc,
  type PrintKind,
  type PrintTemplate,
  type TableBlock,
  type TextBlock,
} from '../lib/print-template';
import { usePrintTemplateReview } from './use-print-template-review';

/**
 * 打印设置。单据和标签的纸张、字段、排版都在这里定。
 * 保存走确认；没改过的种类继续用内置版式。
 * 标签还在这一页选条目打印，打的是当前这份版式。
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
  grid-template-columns: 168px minmax(0, 1fr);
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
.print-block {
  border: 1px solid #f0f0f0;
  border-radius: 8px;
  padding: 10px 12px;
  margin-top: 8px;
  background: #fff;
}
.print-block-head {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  align-items: center;
}
.print-preview-sheet {
  background: #fff;
  border: 1px solid #f0f0f0;
  border-radius: 8px;
  padding: 16px;
  overflow: auto;
}
.print-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 12px;
}
@media (max-width: 900px) {
  .print-settings-body { grid-template-columns: 1fr; }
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
  { title: '单据', kinds: ['order.in', 'order.out', 'picking'] },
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

function blockTitle(kind: PrintKind, block: PrintBlock): string {
  if (block.type === 'spacer') return '空白';
  if (block.type === 'table') return '明细表';
  if (block.type === 'barcode') return block.symbology === 'qr' ? '二维码' : '条码';
  if (!block.field) return '固定文字';
  return fieldById(kind, block.field)?.label ?? '文字';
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

const ALIGN_OPTIONS: { value: Align; label: string }[] = [
  { value: 'left', label: '左' },
  { value: 'center', label: '中' },
  { value: 'right', label: '右' },
];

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
        subtitle="定每种单据和标签印哪些字段、纸张多大、怎么排。保存并确认后才用于打印。"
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
            <Alert
              type="info"
              showIcon
              message="入库单、出库单、拣货单按这里保存的版式打。标签在下面选条目就能打，打的是屏幕上这份，没保存的话下次还是旧版式。"
            />
            <PaperCard template={template} locked={locked} onChange={update} />
            <LayoutCard template={template} locked={locked} onChange={update} />
            <PreviewCard template={template} />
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
              <Button
                disabled={locked || sameTemplate(template, defaultTemplate(kind))}
                onClick={() => update(defaultTemplate(kind))}
              >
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

function PaperCard({
  template,
  locked,
  onChange,
}: {
  template: PrintTemplate;
  locked: boolean;
  onChange: (next: PrintTemplate) => void;
}) {
  const label = isLabelKind(template.kind);
  const patch = (paper: Partial<PrintTemplate['paper']>, columns?: number) => {
    onChange({
      ...template,
      paper: { ...template.paper, ...paper },
      columns: columns ?? template.columns,
    });
  };
  return (
    <Card title="纸张" size="small">
      <Space wrap size={12}>
        <Space size={6}>
          <Typography.Text type="secondary">规格</Typography.Text>
          <Select
            aria-label="纸张"
            style={{ width: 220 }}
            disabled={locked}
            value={paperPresetKey(template.paper)}
            onChange={(key) => {
              const preset = PAPER_PRESETS.find((item) => item.key === key);
              if (preset) patch({ widthMm: preset.widthMm, heightMm: preset.heightMm });
            }}
            options={[
              ...PAPER_PRESETS.map((preset) => ({ value: preset.key, label: preset.label })),
              { value: 'custom', label: '自定义', disabled: true },
            ]}
          />
        </Space>
        <NumberField
          label="宽"
          name="纸张宽度"
          value={template.paper.widthMm}
          min={10}
          max={500}
          unit="mm"
          disabled={locked}
          onChange={(widthMm) => patch({ widthMm })}
        />
        <NumberField
          label="高"
          name="纸张高度"
          value={template.paper.heightMm}
          min={10}
          max={500}
          unit="mm"
          disabled={locked}
          onChange={(heightMm) => patch({ heightMm })}
        />
        <NumberField
          label={label ? '内边距' : '页边距'}
          name="边距"
          value={template.paper.marginMm}
          min={0}
          max={40}
          unit="mm"
          disabled={locked}
          onChange={(marginMm) => patch({ marginMm })}
        />
        {label ? (
          <NumberField
            label="每行"
            name="每行张数"
            value={template.columns}
            min={1}
            max={6}
            unit="张"
            disabled={locked}
            onChange={(columns) => patch({}, columns)}
          />
        ) : null}
      </Space>
    </Card>
  );
}

function NumberField({
  label,
  name,
  value,
  min,
  max,
  unit,
  disabled,
  onChange,
}: {
  label: string;
  name: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <Space size={6}>
      <Typography.Text type="secondary">{label}</Typography.Text>
      <InputNumber
        aria-label={name}
        min={min}
        max={max}
        precision={0}
        disabled={disabled}
        value={value}
        onChange={(next) => {
          if (typeof next === 'number') onChange(next);
        }}
        style={{ width: 72 }}
      />
      <Typography.Text type="secondary">{unit}</Typography.Text>
    </Space>
  );
}

function LayoutCard({
  template,
  locked,
  onChange,
}: {
  template: PrintTemplate;
  locked: boolean;
  onChange: (next: PrintTemplate) => void;
}) {
  const unused = nextUnusedDocField(template.kind, template);
  const lineFields = fieldsOf(template.kind).line;
  const replace = (id: string, block: PrintBlock) => {
    onChange({ ...template, blocks: template.blocks.map((item) => (item.id === id ? block : item)) });
  };
  return (
    <Card title="字段和排版" size="small">
      <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
        从上到下就是纸上的顺序。文字可以半行并排，明细表决定有哪些列。
      </Typography.Paragraph>
      {template.blocks.map((block, index) => (
        <BlockEditor
          key={block.id}
          kind={template.kind}
          block={block}
          index={index}
          total={template.blocks.length}
          locked={locked}
          onChange={(next) => replace(block.id, next)}
          onMove={(delta) => onChange(moveBlock(template, index, delta))}
          onRemove={() => onChange(removeBlock(template, block.id))}
        />
      ))}
      <Space wrap style={{ marginTop: 12 }}>
        <Button
          size="small"
          disabled={locked || !unused}
          onClick={() => unused && onChange({ ...template, blocks: [...template.blocks, newTextBlock(template.kind, unused)] })}
        >
          加文字字段
        </Button>
        <Button
          size="small"
          disabled={locked}
          onClick={() => onChange({ ...template, blocks: [...template.blocks, newStaticBlock()] })}
        >
          加固定文字
        </Button>
        <Button
          size="small"
          disabled={locked}
          onClick={() => onChange({ ...template, blocks: [...template.blocks, newBarcodeBlock(template.kind)] })}
        >
          加条码
        </Button>
        {lineFields.length > 0 ? (
          <Button
            size="small"
            disabled={locked}
            onClick={() => onChange({ ...template, blocks: [...template.blocks, newTableBlock(template.kind)] })}
          >
            加明细表
          </Button>
        ) : null}
        <Button size="small" disabled={locked} onClick={() => onChange({ ...template, blocks: [...template.blocks, newSpacer()] })}>
          加空白
        </Button>
      </Space>
    </Card>
  );
}

function BlockEditor({
  kind,
  block,
  index,
  total,
  locked,
  onChange,
  onMove,
  onRemove,
}: {
  kind: PrintKind;
  block: PrintBlock;
  index: number;
  total: number;
  locked: boolean;
  onChange: (next: PrintBlock) => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
}) {
  const title = blockTitle(kind, block);
  return (
    <div className="print-block">
      <div className="print-block-head">
        <Typography.Text strong>{title}</Typography.Text>
        <Space size={4}>
          <Button size="small" aria-label={`上移${title}`} disabled={locked || index === 0} onClick={() => onMove(-1)}>
            上移
          </Button>
          <Button size="small" aria-label={`下移${title}`} disabled={locked || index === total - 1} onClick={() => onMove(1)}>
            下移
          </Button>
          <Button size="small" aria-label={`删除${title}`} disabled={locked} onClick={onRemove}>
            删除
          </Button>
        </Space>
      </div>
      {block.type === 'text' ? <TextFields kind={kind} block={block} locked={locked} onChange={onChange} /> : null}
      {block.type === 'barcode' ? <BarcodeFields kind={kind} block={block} locked={locked} onChange={onChange} /> : null}
      {block.type === 'table' ? <TableFields kind={kind} block={block} locked={locked} onChange={onChange} /> : null}
      {block.type === 'spacer' ? (
        <div style={{ marginTop: 8 }}>
          <NumberField
            label="高度"
            name={`空白高度${block.id}`}
            value={block.heightMm}
            min={1}
            max={80}
            unit="mm"
            disabled={locked}
            onChange={(heightMm) => onChange({ ...block, heightMm })}
          />
        </div>
      ) : null}
    </div>
  );
}

function TextFields({
  kind,
  block,
  locked,
  onChange,
}: {
  kind: PrintKind;
  block: TextBlock;
  locked: boolean;
  onChange: (next: TextBlock) => void;
}) {
  const docFields = fieldsOf(kind).doc;
  return (
    <Space direction="vertical" size={8} style={{ width: '100%', marginTop: 8 }}>
      {block.field ? (
        <Space wrap size={8}>
          <Select
            aria-label="绑定字段"
            style={{ width: 180 }}
            disabled={locked}
            value={block.field}
            onChange={(field) => {
              const known = fieldById(kind, field);
              onChange({ ...block, field, label: known?.label ?? block.label, hideEmpty: known?.hideEmpty ?? block.hideEmpty });
            }}
            options={docFields.map((field) => ({ value: field.id, label: field.label }))}
          />
          <Input
            aria-label="字段名"
            style={{ width: 140 }}
            disabled={locked}
            value={block.label}
            maxLength={40}
            onChange={(event) => onChange({ ...block, label: event.target.value })}
          />
          <Space size={4}>
            <Switch size="small" disabled={locked} checked={block.showLabel} onChange={(showLabel) => onChange({ ...block, showLabel })} />
            <span>显示字段名</span>
          </Space>
          <Space size={4}>
            <Switch size="small" disabled={locked} checked={block.hideEmpty} onChange={(hideEmpty) => onChange({ ...block, hideEmpty })} />
            <span>没内容不印</span>
          </Space>
        </Space>
      ) : (
        <Input.TextArea
          aria-label="固定文字"
          disabled={locked}
          value={block.text}
          maxLength={200}
          autoSize={{ minRows: 1, maxRows: 3 }}
          onChange={(event) => onChange({ ...block, text: event.target.value })}
        />
      )}
      <Space wrap size={8}>
        <NumberField
          label="字号"
          name="字号"
          value={block.fontSize}
          min={8}
          max={36}
          unit=""
          disabled={locked}
          onChange={(fontSize) => onChange({ ...block, fontSize })}
        />
        <Space size={4}>
          <Switch size="small" disabled={locked} checked={block.bold} onChange={(bold) => onChange({ ...block, bold })} />
          <span>加粗</span>
        </Space>
        <Radio.Group
          size="small"
          disabled={locked}
          value={block.align}
          onChange={(event) => onChange({ ...block, align: event.target.value as Align })}
          options={ALIGN_OPTIONS}
        />
        <Radio.Group
          size="small"
          disabled={locked}
          value={block.span}
          onChange={(event) => onChange({ ...block, span: event.target.value as 12 | 24 })}
          options={[
            { value: 24, label: '整行' },
            { value: 12, label: '半行' },
          ]}
        />
      </Space>
    </Space>
  );
}

function BarcodeFields({
  kind,
  block,
  locked,
  onChange,
}: {
  kind: PrintKind;
  block: BarcodeBlock;
  locked: boolean;
  onChange: (next: BarcodeBlock) => void;
}) {
  return (
    <Space wrap size={8} style={{ marginTop: 8 }}>
      <Select
        aria-label="条码字段"
        style={{ width: 160 }}
        disabled={locked}
        value={block.field}
        onChange={(field) => onChange({ ...block, field })}
        options={fieldsOf(kind).doc.map((field) => ({ value: field.id, label: field.label }))}
      />
      <Radio.Group
        size="small"
        disabled={locked}
        value={block.symbology}
        onChange={(event) => onChange({ ...block, symbology: event.target.value as BarcodeBlock['symbology'] })}
        options={[
          { value: 'code128', label: '条码' },
          { value: 'qr', label: '二维码' },
        ]}
      />
      <NumberField
        label="高度"
        name="条码高度"
        value={block.heightMm}
        min={8}
        max={80}
        unit="mm"
        disabled={locked}
        onChange={(heightMm) => onChange({ ...block, heightMm })}
      />
      <Space size={4}>
        <Switch size="small" disabled={locked} checked={block.showValue} onChange={(showValue) => onChange({ ...block, showValue })} />
        <span>印出码值</span>
      </Space>
      <Radio.Group
        size="small"
        disabled={locked}
        value={block.align}
        onChange={(event) => onChange({ ...block, align: event.target.value as Align })}
        options={ALIGN_OPTIONS}
      />
    </Space>
  );
}

function TableFields({
  kind,
  block,
  locked,
  onChange,
}: {
  kind: PrintKind;
  block: TableBlock;
  locked: boolean;
  onChange: (next: TableBlock) => void;
}) {
  const lineFields = fieldsOf(kind).line;
  return (
    <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
      {lineFields.map((field) => {
        const index = block.columns.findIndex((column) => column.field === field.id);
        const column = index >= 0 ? block.columns[index] : null;
        return (
          <div key={field.id}>
            <Checkbox
              aria-label={`显示${field.label}`}
              disabled={locked}
              checked={column !== null}
              onChange={(event) => onChange(toggleColumn(block, field, event.target.checked))}
            >
              {field.label}
            </Checkbox>
            {column ? (
              <Space wrap size={8} style={{ margin: '4px 0 0 24px' }}>
                <Input
                  aria-label={`表头${field.label}`}
                  style={{ width: 120 }}
                  disabled={locked}
                  value={column.heading}
                  maxLength={40}
                  onChange={(event) => {
                    const columns = block.columns.slice();
                    columns[index] = { ...column, heading: event.target.value };
                    onChange({ ...block, columns });
                  }}
                />
                <Select
                  aria-label={`对齐${field.label}`}
                  style={{ width: 76 }}
                  disabled={locked}
                  value={column.align}
                  onChange={(align) => {
                    const columns = block.columns.slice();
                    columns[index] = { ...column, align };
                    onChange({ ...block, columns });
                  }}
                  options={ALIGN_OPTIONS}
                />
                <NumberField
                  label="列宽"
                  name={`列宽${field.label}`}
                  value={column.width}
                  min={0}
                  max={80}
                  unit="%"
                  disabled={locked}
                  onChange={(width) => {
                    const columns = block.columns.slice();
                    columns[index] = { ...column, width };
                    onChange({ ...block, columns });
                  }}
                />
                <Button size="small" aria-label={`上移列${field.label}`} disabled={locked || index === 0} onClick={() => onChange(moveColumn(block, index, -1))}>
                  上移
                </Button>
                <Button
                  size="small"
                  aria-label={`下移列${field.label}`}
                  disabled={locked || index === block.columns.length - 1}
                  onClick={() => onChange(moveColumn(block, index, 1))}
                >
                  下移
                </Button>
              </Space>
            ) : null}
          </div>
        );
      })}
      <Space wrap size={8}>
        <Select
          aria-label="明细排序"
          allowClear
          placeholder="不排序"
          style={{ width: 160 }}
          disabled={locked}
          value={block.sortField || undefined}
          onChange={(value) => onChange({ ...block, sortField: value ?? '' })}
          options={lineFields.map((field) => ({ value: field.id, label: field.label }))}
        />
        <Select
          aria-label="合计字段"
          allowClear
          placeholder="不印合计"
          style={{ width: 160 }}
          disabled={locked}
          value={block.totalField || undefined}
          onChange={(value) => onChange({ ...block, totalField: value ?? '' })}
          options={lineFields.map((field) => ({ value: field.id, label: field.label }))}
        />
        {block.totalField ? (
          <Input
            aria-label="合计名称"
            style={{ width: 120 }}
            disabled={locked}
            value={block.totalLabel}
            maxLength={40}
            onChange={(event) => onChange({ ...block, totalLabel: event.target.value })}
          />
        ) : null}
        <NumberField
          label="表字号"
          name="表字号"
          value={block.fontSize}
          min={8}
          max={24}
          unit=""
          disabled={locked}
          onChange={(fontSize) => onChange({ ...block, fontSize })}
        />
      </Space>
    </div>
  );
}

function PreviewCard({ template }: { template: PrintTemplate }) {
  const doc = sampleDoc(template.kind);
  return (
    <Card
      size="small"
      title={`预览 · ${template.paper.widthMm} × ${template.paper.heightMm} mm`}
    >
      <Typography.Paragraph type="secondary" style={{ marginTop: 0 }}>
        示例数据，用来看版式。真正打印时换成单据或标签上的内容。
      </Typography.Paragraph>
      <div className="print-preview-sheet" data-testid="print-layout-preview">
        {isLabelKind(template.kind) ? <LabelSheet template={template} doc={doc} /> : <DocumentSheet template={template} doc={doc} />}
      </div>
    </Card>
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
          <NumberField label="每个" name="打印份数" value={copies} min={1} max={999} unit="份" disabled={false} onChange={setCopies} />
        </Space>
        <Typography.Text type="secondary">
          打印对话框里缩放要选「实际大小 / 100%」，标签尺寸才是 1:1。
        </Typography.Text>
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

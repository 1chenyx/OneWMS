import { useEffect, useMemo, useRef, useState } from 'react';
import Moveable from 'react-moveable';
import { Button, Input, InputNumber, Radio, Select, Space, Switch, Typography } from 'antd';
import { PaperFace } from './print-template-view';
import {
  PAPER_PRESETS,
  addBarcode,
  addDocField,
  addLine,
  addStaticText,
  addTable,
  contentBox,
  fieldsOf,
  fieldById,
  firstTable,
  isLabelKind,
  moveColumn,
  nextUnusedDocField,
  paperPresetKey,
  patchColumn,
  placeGeometry,
  placeItems,
  removeColumn,
  removeItem,
  reorderColumns,
  replaceItem,
  sampleDoc,
  setPaper,
  singleField,
  toggleColumn,
  type Align,
  type BarcodeItem,
  type PrintTemplate,
  type TableItem,
  type TextItem,
} from '../lib/print-template';

/**
 * 纸面编辑器。react-moveable 负责拖动、拉角和贴边。
 * 字段从左侧放上纸，右侧改绑定和字号。明细列按纸上从左到右排，拖表头换顺序。
 */

const ALIGN_OPTIONS: { value: Align; label: string }[] = [
  { value: 'left', label: '左' },
  { value: 'center', label: '中' },
  { value: 'right', label: '右' },
];

export function PrintDesigner({
  template,
  locked,
  onChange,
}: {
  template: PrintTemplate;
  locked: boolean;
  onChange: (next: PrintTemplate) => void;
}) {
  const paperRef = useRef<HTMLDivElement>(null);
  const past = useRef<PrintTemplate[]>([]);
  const future = useRef<PrintTemplate[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pxPerMm, setPxPerMm] = useState(() => (isLabelKind(template.kind) ? 6 : 2.6));
  const [pastCount, setPastCount] = useState(0);
  const [futureCount, setFutureCount] = useState(0);
  const doc = useMemo(() => sampleDoc(template.kind), [template.kind]);
  const placed = useMemo(() => placeItems(template, doc), [template, doc]);
  const selected = template.items.find((item) => item.id === selectedId) ?? null;
  const table = (selected?.type === 'table' ? selected : firstTable(template));
  const lineFields = fieldsOf(template.kind).line;
  const docFields = fieldsOf(template.kind).doc;

  const commit = (next: PrintTemplate) => {
    past.current.push(template);
    if (past.current.length > 50) past.current.shift();
    future.current = [];
    setPastCount(past.current.length);
    setFutureCount(0);
    onChange(next);
  };

  const undo = () => {
    const prev = past.current.pop();
    if (!prev || locked) return;
    future.current.push(template);
    setPastCount(past.current.length);
    setFutureCount(future.current.length);
    onChange(prev);
  };

  const redo = () => {
    const next = future.current.pop();
    if (!next || locked) return;
    past.current.push(template);
    setPastCount(past.current.length);
    setFutureCount(future.current.length);
    onChange(next);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (locked) return;
      if ((event.key === 'Delete' || event.key === 'Backspace') && selected) {
        event.preventDefault();
        setSelectedId(null);
        commit(removeItem(template, selected.id));
        return;
      }
      if (!selected) return;
      const step = event.shiftKey ? 5 : 1;
      const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
      if (!delta) return;
      event.preventDefault();
      commit(placeGeometry(template, selected.id, {
        x: selected.x + delta[0],
        y: selected.y + delta[1],
        w: selected.w,
        h: selected.h,
      }));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const target = selectedId && paperRef.current
    ? paperRef.current.querySelector<HTMLElement>(`[data-item-id="${selectedId}"]`)
    : null;
  const guides = paperRef.current
    ? [...paperRef.current.querySelectorAll<HTMLElement>('[data-item-id]')].filter((el) => el.dataset.itemId !== selectedId)
    : [];
  const box = contentBox(template);

  const applyDrag = (left: number, top: number, width: number, height: number) => {
    if (!selected) return;
    const visual = placed.find((entry) => entry.item.id === selected.id);
    if (!visual) return;
    commit(placeGeometry(template, selected.id, {
      x: left / pxPerMm,
      y: selected.y + top / pxPerMm - visual.y,
      w: width / pxPerMm,
      h: selected.h + height / pxPerMm - visual.h,
    }));
  };

  return (
    <div className="print-designer">
      <div className="print-designer-bar">
        <Space wrap size={8}>
          <Select
            aria-label="纸张"
            style={{ width: 200 }}
            disabled={locked}
            value={paperPresetKey(template.paper)}
            onChange={(key) => {
              const preset = PAPER_PRESETS.find((item) => item.key === key);
              if (preset) commit(setPaper(template, { widthMm: preset.widthMm, heightMm: preset.heightMm }));
            }}
            options={[
              ...PAPER_PRESETS.map((preset) => ({ value: preset.key, label: preset.label })),
              { value: 'custom', label: '自定义', disabled: true },
            ]}
          />
          <NumberField name="纸张宽度" value={template.paper.widthMm} min={10} max={500} disabled={locked} onChange={(widthMm) => commit(setPaper(template, { widthMm }))} />
          <Typography.Text type="secondary">×</Typography.Text>
          <NumberField name="纸张高度" value={template.paper.heightMm} min={10} max={500} disabled={locked} onChange={(heightMm) => commit(setPaper(template, { heightMm }))} />
          <Typography.Text type="secondary">mm</Typography.Text>
          <Typography.Text type="secondary">{isLabelKind(template.kind) ? '内边距' : '页边距'}</Typography.Text>
          <NumberField name="边距" value={template.paper.marginMm} min={0} max={40} disabled={locked} onChange={(marginMm) => commit(setPaper(template, { marginMm }))} />
          {isLabelKind(template.kind) ? (
            <>
              <Typography.Text type="secondary">每行</Typography.Text>
              <NumberField name="每行张数" value={template.columns} min={1} max={6} disabled={locked} onChange={(columns) => commit(setPaper(template, {}, columns))} />
            </>
          ) : null}
          <Button size="small" disabled={locked || pxPerMm <= 1.6} onClick={() => setPxPerMm((value) => Math.max(1.6, Math.round(value / 1.2 * 10) / 10))}>
            缩小
          </Button>
          <Button size="small" disabled={locked || pxPerMm >= 12} onClick={() => setPxPerMm((value) => Math.min(12, Math.round(value * 1.2 * 10) / 10))}>
            放大
          </Button>
          <Button size="small" disabled={locked || pastCount === 0} onClick={undo}>
            撤销
          </Button>
          <Button size="small" disabled={locked || futureCount === 0} onClick={redo}>
            重做
          </Button>
        </Space>
      </div>
      <div className="print-designer-body">
        <div className="print-palette">
          <Typography.Text type="secondary">放到纸上</Typography.Text>
          <Button block size="small" disabled={locked || !nextUnusedDocField(template.kind, template)} onClick={() => {
            const fieldId = nextUnusedDocField(template.kind, template);
            if (fieldId) commit(addDocField(template, fieldId));
          }}>
            加文字字段
          </Button>
          <Button block size="small" disabled={locked} onClick={() => commit(addStaticText(template))}>
            加固定文字
          </Button>
          <Button block size="small" disabled={locked} onClick={() => commit(addBarcode(template, 'code128'))}>
            加条码
          </Button>
          <Button block size="small" disabled={locked} onClick={() => commit(addBarcode(template, 'qr'))}>
            加二维码
          </Button>
          {lineFields.length > 0 ? (
            <Button block size="small" disabled={locked} onClick={() => commit(addTable(template))}>
              加明细表
            </Button>
          ) : null}
          <Button block size="small" disabled={locked} onClick={() => commit(addLine(template))}>
            加横线
          </Button>
          <Typography.Text type="secondary">单据字段</Typography.Text>
          {docFields.map((field) => (
            <Button block key={field.id} size="small" disabled={locked} onClick={() => commit(addDocField(template, field.id))}>
              {field.label}
            </Button>
          ))}
        </div>
        <div className="print-desk">
          <PaperFace
            template={template}
            doc={doc}
            pxPerMm={pxPerMm}
            selectedId={selectedId}
            onSelect={locked ? undefined : setSelectedId}
            testId="print-layout-preview"
            paperRef={paperRef}
            onTableChange={locked ? undefined : (next) => commit(replaceItem(template, next))}
          />
          {target && !locked ? (
            <Moveable
              target={target}
              rootContainer={paperRef}
              draggable
              resizable
              snappable
              snapThreshold={4}
              bounds={{ position: 'css', left: 0, top: 0, right: 0, bottom: 0 }}
              elementGuidelines={guides}
              verticalGuidelines={[box.x * pxPerMm, (template.paper.widthMm - template.paper.marginMm) * pxPerMm]}
              horizontalGuidelines={[box.y * pxPerMm, (template.paper.heightMm - template.paper.marginMm) * pxPerMm]}
              origin={false}
              throttleDrag={0}
              throttleResize={0}
              onDragStart={({ inputEvent }) => {
                const node = inputEvent?.target as HTMLElement | null;
                if (node?.closest?.('[data-col-grip], [data-col-resize]')) return false;
              }}
              onDrag={({ target: el, left, top }) => {
                el.style.left = `${left}px`;
                el.style.top = `${top}px`;
              }}
              onDragEnd={({ lastEvent }) => {
                if (!lastEvent || !selected) return;
                applyDrag(lastEvent.left, lastEvent.top, selected.w * pxPerMm, selected.h * pxPerMm);
              }}
              onResize={({ target: el, width, height, drag }) => {
                el.style.width = `${width}px`;
                el.style.height = `${height}px`;
                el.style.left = `${drag.left}px`;
                el.style.top = `${drag.top}px`;
              }}
              onResizeEnd={({ lastEvent }) => {
                if (!lastEvent) return;
                applyDrag(lastEvent.drag.left, lastEvent.drag.top, lastEvent.width, lastEvent.height);
              }}
            />
          ) : null}
        </div>
        <div className="print-props">
          <Typography.Paragraph type="secondary" style={{ marginTop: 0 }}>
            拖单元格移动整表，拉角改大小。表头拖动换列，表头右缘改列宽。方向键微调，Delete 删除。虚线是页边距。纸上是示例。明细超出格子时，下面的内容会下移。
          </Typography.Paragraph>
          {selected?.type === 'text' ? (
            <TextProps item={selected} kind={template.kind} locked={locked} onChange={(next) => commit(replaceItem(template, next))} />
          ) : null}
          {selected?.type === 'barcode' ? (
            <BarcodeProps item={selected} kind={template.kind} locked={locked} onChange={(next) => commit(replaceItem(template, next))} />
          ) : null}
          {selected?.type === 'line' ? <Typography.Text type="secondary">横线。拉左右两边改长短。</Typography.Text> : null}
          {selected ? (
            <Button size="small" danger disabled={locked} onClick={() => { setSelectedId(null); commit(removeItem(template, selected.id)); }}>
              删除这块
            </Button>
          ) : (
            <Typography.Text type="secondary">还没有选中。点纸上的一块，或从左边加。</Typography.Text>
          )}
          {table && lineFields.length > 0 && (selected == null || selected.type === 'table') ? (
            <TableProps
              item={table}
              kind={template.kind}
              locked={locked}
              onChange={(next) => commit(replaceItem(template, next))}
            />
          ) : null}
          {table && selected && selected.type !== 'table' ? (
            <Button size="small" disabled={locked} onClick={() => setSelectedId(table.id)}>
              调整明细列
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function NumberField({
  name,
  value,
  min,
  max,
  disabled,
  onChange,
}: {
  name: string;
  value: number;
  min: number;
  max: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  return (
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
  );
}

function TextProps({
  item,
  kind,
  locked,
  onChange,
}: {
  item: TextItem;
  kind: PrintTemplate['kind'];
  locked: boolean;
  onChange: (next: TextItem) => void;
}) {
  const bound = singleField(item.text);
  return (
    <Space direction="vertical" size={8} style={{ width: '100%' }}>
      <Select
        aria-label="绑定字段"
        style={{ width: '100%' }}
        disabled={locked}
        value={bound ?? ''}
        onChange={(field) => {
          if (!field) onChange({ ...item, text: '固定文字', hideEmpty: false });
          else {
            const known = fieldById(kind, field);
            onChange({ ...item, text: `${known?.label ?? field}：{${field}}`, hideEmpty: known?.hideEmpty ?? true });
          }
        }}
        options={[
          { value: '', label: '固定文字' },
          ...fieldsOf(kind).doc.map((field) => ({ value: field.id, label: field.label })),
        ]}
      />
      <Input.TextArea
        aria-label="文字内容"
        disabled={locked}
        value={item.text}
        maxLength={200}
        autoSize={{ minRows: 2, maxRows: 4 }}
        onChange={(event) => onChange({ ...item, text: event.target.value })}
      />
      <Typography.Text type="secondary">{'{字段} 会换成单据上的值，例如 {orderNo}。'}</Typography.Text>
      <Space wrap size={8}>
        <NumberField name="字号" value={item.fontSize} min={6} max={72} disabled={locked} onChange={(fontSize) => onChange({ ...item, fontSize })} />
        <Space size={4}>
          <Switch size="small" disabled={locked} checked={item.bold} onChange={(bold) => onChange({ ...item, bold })} />
          <span>加粗</span>
        </Space>
        <Space size={4}>
          <Switch size="small" disabled={locked} checked={item.hideEmpty} onChange={(hideEmpty) => onChange({ ...item, hideEmpty })} />
          <span>没内容不印</span>
        </Space>
        <Radio.Group
          size="small"
          disabled={locked}
          value={item.align}
          onChange={(event) => onChange({ ...item, align: event.target.value as Align })}
          options={ALIGN_OPTIONS}
        />
      </Space>
    </Space>
  );
}

function BarcodeProps({
  item,
  kind,
  locked,
  onChange,
}: {
  item: BarcodeItem;
  kind: PrintTemplate['kind'];
  locked: boolean;
  onChange: (next: BarcodeItem) => void;
}) {
  return (
    <Space direction="vertical" size={8} style={{ width: '100%' }}>
      <Select
        aria-label="条码字段"
        style={{ width: '100%' }}
        disabled={locked}
        value={item.field}
        onChange={(field) => onChange({ ...item, field })}
        options={fieldsOf(kind).doc.map((field) => ({ value: field.id, label: field.label }))}
      />
      <Radio.Group
        size="small"
        disabled={locked}
        value={item.symbology}
        onChange={(event) => onChange({ ...item, symbology: event.target.value as BarcodeItem['symbology'] })}
        options={[
          { value: 'code128', label: '条码' },
          { value: 'qr', label: '二维码' },
        ]}
      />
      <Space size={4}>
        <Switch size="small" disabled={locked} checked={item.showValue} onChange={(showValue) => onChange({ ...item, showValue })} />
        <span>印出码值</span>
      </Space>
    </Space>
  );
}

function TableProps({
  item,
  kind,
  locked,
  onChange,
}: {
  item: TableItem;
  kind: PrintTemplate['kind'];
  locked: boolean;
  onChange: (next: TableItem) => void;
}) {
  const lineFields = fieldsOf(kind).line;
  const [addTick, setAddTick] = useState(0);
  const [overField, setOverField] = useState<string | null>(null);
  const unused = lineFields.filter((field) => !item.columns.some((column) => column.field === field.id));
  const labelOf = (field: string, heading: string) => fieldById(kind, field)?.label || heading || field;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className="print-col-head">
        <Typography.Text strong>明细列</Typography.Text>
        <Select
          key={addTick}
          aria-label="加一列"
          size="small"
          placeholder="加一列"
          disabled={locked || unused.length === 0}
          style={{ width: 112 }}
          popupMatchSelectWidth={false}
          onChange={(fieldId: string) => {
            const field = lineFields.find((entry) => entry.id === fieldId);
            if (field) onChange(toggleColumn(item, field, true));
            setAddTick((tick) => tick + 1);
          }}
          options={unused.map((field) => ({ value: field.id, label: field.label }))}
        />
      </div>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        下面的顺序就是纸上从左到右。拖动 ⋮⋮ 或表头换位置。
      </Typography.Text>
      <div className="print-col-list">
        {item.columns.length === 0 ? <Typography.Text type="secondary">还没有列。</Typography.Text> : null}
        {item.columns.map((column, index) => {
          const label = labelOf(column.field, column.heading);
          return (
            <div
              key={column.field}
              className={overField === column.field ? 'print-col is-over' : 'print-col'}
              onDragOver={(event) => {
                event.preventDefault();
                setOverField(column.field);
              }}
              onDrop={(event) => {
                event.preventDefault();
                const from = event.dataTransfer.getData('application/x-print-column') || event.dataTransfer.getData('text/plain');
                setOverField(null);
                if (from) onChange(reorderColumns(item, from, column.field));
              }}
            >
              <div className="print-col-line">
                <span
                  aria-hidden
                  draggable={!locked}
                  title="拖动换顺序"
                  onDragStart={(event) => {
                    event.dataTransfer.setData('application/x-print-column', column.field);
                    event.dataTransfer.setData('text/plain', column.field);
                    event.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragEnd={() => setOverField(null)}
                  style={{ cursor: locked ? 'default' : 'grab', color: '#8c8c8c', userSelect: 'none' }}
                >
                  ⋮⋮
                </span>
                <span style={{ flex: 1 }}>{index + 1}. {label}</span>
                <Button size="small" type="text" danger aria-label={`去掉${label}`} disabled={locked} onClick={() => onChange(removeColumn(item, column.field))}>
                  去掉
                </Button>
              </div>
              <div className="print-col-line">
                <Input
                  aria-label={`表头${label}`}
                  size="small"
                  disabled={locked}
                  value={column.heading}
                  maxLength={40}
                  placeholder="表头"
                  onChange={(event) => onChange(patchColumn(item, column.field, { heading: event.target.value }))}
                />
                <Select
                  aria-label={`对齐${label}`}
                  size="small"
                  disabled={locked}
                  value={column.align}
                  style={{ width: 72 }}
                  onChange={(align) => onChange(patchColumn(item, column.field, { align }))}
                  options={ALIGN_OPTIONS}
                />
              </div>
              <div className="print-col-line">
                <Button size="small" aria-label={`左移列${label}`} disabled={locked || index === 0} onClick={() => onChange(moveColumn(item, index, -1))}>
                  左移
                </Button>
                <Button
                  size="small"
                  aria-label={`右移列${label}`}
                  disabled={locked || index === item.columns.length - 1}
                  onClick={() => onChange(moveColumn(item, index, 1))}
                >
                  右移
                </Button>
                <span style={{ flex: 1 }} />
                <Typography.Text type="secondary">列宽</Typography.Text>
                <InputNumber
                  aria-label={`列宽${label}`}
                  size="small"
                  min={0}
                  max={100}
                  precision={0}
                  disabled={locked}
                  placeholder="自动"
                  value={column.width > 0 ? column.width : null}
                  onChange={(value) => onChange(patchColumn(item, column.field, { width: typeof value === 'number' ? value : 0 }))}
                  style={{ width: 72 }}
                />
                <span>%</span>
              </div>
              <label className="print-col-line">
                <input
                  type="checkbox"
                  aria-label={`空列不印${label}`}
                  disabled={locked}
                  checked={column.hideEmpty}
                  onChange={(event) => onChange(patchColumn(item, column.field, { hideEmpty: event.target.checked }))}
                />
                <span>这一列全空时不印</span>
              </label>
            </div>
          );
        })}
      </div>
      <Typography.Text type="secondary">按字段排序</Typography.Text>
      <Select
        aria-label="明细排序"
        allowClear
        placeholder="不排序"
        style={{ width: '100%' }}
        disabled={locked}
        value={item.sortField || undefined}
        onChange={(value) => onChange({ ...item, sortField: value ?? '' })}
        options={lineFields.map((field) => ({ value: field.id, label: field.label }))}
      />
      <Typography.Text type="secondary">合计</Typography.Text>
      <Select
        aria-label="合计字段"
        allowClear
        placeholder="不印合计"
        style={{ width: '100%' }}
        disabled={locked}
        value={item.totalField || undefined}
        onChange={(value) => onChange({ ...item, totalField: value ?? '', totalLabel: value ? item.totalLabel || '合计' : '' })}
        options={lineFields.map((field) => ({ value: field.id, label: field.label }))}
      />
      {item.totalField ? (
        <Input
          aria-label="合计名称"
          disabled={locked}
          value={item.totalLabel}
          maxLength={40}
          onChange={(event) => onChange({ ...item, totalLabel: event.target.value })}
        />
      ) : null}
      <Space size={6}>
        <Typography.Text type="secondary">表字号</Typography.Text>
        <NumberField name="表字号" value={item.fontSize} min={6} max={24} disabled={locked} onChange={(fontSize) => onChange({ ...item, fontSize })} />
      </Space>
    </div>
  );
}

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent as ReactDragEvent, type ReactNode } from 'react';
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
  alignItem,
  bringToFront,
  contentBox,
  duplicateItem,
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
  sameTemplate,
  setPaper,
  singleField,
  toggleColumn,
  type Align,
  type BarcodeItem,
  type DesignItem,
  type PrintDoc,
  type PrintTemplate,
  type TableItem,
  type TextItem,
} from '../lib/print-template';

/**
 * 套打编辑器。左边的字段拖到纸上，标尺按毫米。
 * 点中一块后，右边改坐标和内容；方向键、Ctrl+Z、Delete 跟普通编辑器一样。
 * react-moveable 负责拖动、拉角和贴边。明细列按纸上从左到右排，拖表头换顺序。
 */

const RULER = 26;
const ZOOM_AT_100 = 96 / 25.4;
const INSERT_MIME = 'application/x-print-insert';

type InsertSpec =
  | { op: 'field'; fieldId: string }
  | { op: 'text' }
  | { op: 'barcode'; symbology: 'code128' | 'qr' }
  | { op: 'table' }
  | { op: 'line' };

function parseSpec(raw: string): InsertSpec | null {
  try {
    const value = JSON.parse(raw) as InsertSpec;
    if (!value || typeof value !== 'object' || !('op' in value)) return null;
    if (value.op === 'field' && typeof value.fieldId === 'string') return value;
    if (value.op === 'text' || value.op === 'table' || value.op === 'line') return value;
    if (value.op === 'barcode' && (value.symbology === 'code128' || value.symbology === 'qr')) return value;
    return null;
  } catch {
    return null;
  }
}

function addedId(before: PrintTemplate, after: PrintTemplate): string | null {
  const prev = new Set(before.items.map((item) => item.id));
  return after.items.find((item) => !prev.has(item.id))?.id ?? null;
}

/** 鼠标落在纸上的视觉位置，换回存着的 y。表格撑高时，下面的块在画的时候才下移。 */
function storedAt(template: PrintTemplate, doc: PrintDoc, visualX: number, visualY: number): { x: number; y: number } {
  const ordered = [...placeItems(template, doc)].sort((a, b) => a.item.y - b.item.y || a.item.x - b.item.x);
  let shift = 0;
  for (const entry of ordered) {
    if (entry.y <= visualY + 0.2) shift = entry.y - entry.item.y;
  }
  return { x: visualX, y: visualY - shift };
}

function roundMm(value: number, snap: boolean): number {
  const step = snap ? 1 : 0.1;
  return Math.round(value / step) * step;
}

function mmText(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function itemKindLabel(item: DesignItem): string {
  if (item.type === 'text') return '文字';
  if (item.type === 'barcode') return item.symbology === 'qr' ? '二维码' : '条码';
  if (item.type === 'table') return '明细表';
  return '横线';
}

function itemName(item: DesignItem, kind: PrintTemplate['kind']): string {
  if (item.type === 'text') {
    const id = singleField(item.text);
    if (!id) return '固定文字';
    return fieldById(kind, id)?.label ?? id;
  }
  if (item.type === 'barcode') return fieldById(kind, item.field)?.label ?? item.field;
  if (item.type === 'table') return '明细';
  return '横线';
}

function fieldOnPaper(template: PrintTemplate, fieldId: string): boolean {
  return template.items.some((item) => {
    if (item.type === 'text') return item.text.includes(`{${fieldId}}`);
    if (item.type === 'barcode') return item.field === fieldId;
    return false;
  });
}

function insertSpec(template: PrintTemplate, spec: InsertSpec, at?: { x: number; y: number }): PrintTemplate {
  if (spec.op === 'field') return addDocField(template, spec.fieldId, at);
  if (spec.op === 'text') return addStaticText(template, '固定文字', at);
  if (spec.op === 'barcode') return addBarcode(template, spec.symbology, at);
  if (spec.op === 'table') return addTable(template, at);
  return addLine(template, at);
}

function Ruler({ axis, lengthPx, pxPerMm }: { axis: 'x' | 'y'; lengthPx: number; pxPerMm: number }) {
  const lengthMm = pxPerMm > 0 ? lengthPx / pxPerMm : 0;
  const marks: { mm: number; label: boolean }[] = [];
  for (let mm = 10; mm <= lengthMm + 0.1; mm += 10) marks.push({ mm, label: mm % 20 === 0 });
  return (
    <div
      className={axis === 'x' ? 'print-ruler print-ruler-x' : 'print-ruler print-ruler-y'}
      style={axis === 'x' ? { left: RULER, width: lengthPx } : { top: RULER, height: lengthPx }}
      aria-hidden
    >
      {marks.map((mark) => (
        <span
          key={mark.mm}
          className={axis === 'x' ? 'print-tick print-tick-x' : 'print-tick print-tick-y'}
          style={axis === 'x' ? { left: mark.mm * pxPerMm } : { top: mark.mm * pxPerMm }}
        >
          {mark.label ? mark.mm : ''}
        </span>
      ))}
    </div>
  );
}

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
  const rootRef = useRef<HTMLDivElement>(null);
  const deskRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const moveableRef = useRef<Moveable>(null);
  const past = useRef<PrintTemplate[]>([]);
  const future = useRef<PrintTemplate[]>([]);
  const burstRef = useRef<string | null>(null);
  const insertDrag = useRef<InsertSpec | null>(null);
  const pendingScroll = useRef<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [pxPerMm, setPxPerMm] = useState(() => (isLabelKind(template.kind) ? 6 : 2.6));
  const [pastCount, setPastCount] = useState(0);
  const [futureCount, setFutureCount] = useState(0);
  const [grid, setGrid] = useState(true);
  const [snap, setSnap] = useState(true);
  const [dropHot, setDropHot] = useState(false);
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [guides, setGuides] = useState<HTMLElement[]>([]);
  const [armHandles, setArmHandles] = useState(false);
  const doc = useMemo(() => sampleDoc(template.kind), [template.kind]);
  const placed = useMemo(() => placeItems(template, doc), [template, doc]);
  const selected = template.items.find((item) => item.id === selectedId) ?? null;
  const table = (selected?.type === 'table' ? selected : firstTable(template));
  const lineFields = fieldsOf(template.kind).line;
  const docFields = fieldsOf(template.kind).doc;
  const nextField = nextUnusedDocField(template.kind, template);
  const visual = selected ? placed.find((entry) => entry.item.id === selected.id) : null;
  const editing = editingTextId ? template.items.find((item) => item.id === editingTextId) : null;
  const editingVisual = editing ? placed.find((entry) => entry.item.id === editing.id) : null;
  const pageH = Math.max(
    template.paper.heightMm,
    placed.reduce((max, entry) => Math.max(max, entry.y + entry.h), 0) + template.paper.marginMm,
  );
  const paperW = template.paper.widthMm * pxPerMm;
  const paperPxH = pageH * pxPerMm;
  const zoomPct = Math.round((pxPerMm / ZOOM_AT_100) * 100);

  const commit = (next: PrintTemplate, burst?: string) => {
    if (locked || sameTemplate(template, next)) return;
    if (burst && burstRef.current === burst) {
      onChange(next);
      return;
    }
    past.current.push(template);
    if (past.current.length > 50) past.current.shift();
    future.current = [];
    burstRef.current = burst ?? null;
    setPastCount(past.current.length);
    setFutureCount(0);
    onChange(next);
  };

  const undo = () => {
    const prev = past.current.pop();
    if (!prev || locked) return;
    future.current.push(template);
    burstRef.current = null;
    setPastCount(past.current.length);
    setFutureCount(future.current.length);
    setEditingTextId(null);
    onChange(prev);
  };

  const redo = () => {
    const next = future.current.pop();
    if (!next || locked) return;
    past.current.push(template);
    burstRef.current = null;
    setPastCount(past.current.length);
    setFutureCount(future.current.length);
    setEditingTextId(null);
    onChange(next);
  };

  const applyInsert = (next: PrintTemplate) => {
    if (sameTemplate(next, template)) return;
    const id = addedId(template, next);
    if (id) {
      setSelectedId(id);
      pendingScroll.current = id;
    }
    setEditingTextId(null);
    commit(next);
  };

  const removeSelected = () => {
    if (!selected || locked) return;
    setSelectedId(null);
    setEditingTextId(null);
    commit(removeItem(template, selected.id));
  };

  const nudge = (dx: number, dy: number) => {
    if (!selected || locked) return;
    commit(placeGeometry(template, selected.id, {
      x: selected.x + dx,
      y: selected.y + dy,
      w: selected.w,
      h: selected.h,
    }));
  };

  const fitPaper = () => {
    const desk = deskRef.current;
    if (!desk) return;
    const available = desk.clientWidth - 32 - RULER;
    if (available <= 40) return;
    const next = Math.min(12, Math.max(1.6, Math.round((available / template.paper.widthMm) * 10) / 10));
    setPxPerMm(next);
  };

  const zoomBy = (dir: 1 | -1) => {
    setPxPerMm((value) => {
      const next = dir > 0 ? value * 1.2 : value / 1.2;
      return Math.min(12, Math.max(1.6, Math.round(next * 10) / 10));
    });
  };

  const patchGeom = (part: Partial<{ x: number; y: number; w: number; h: number }>) => {
    if (!selected || !visual) return;
    const x = part.x ?? selected.x;
    const y = selected.y + ((part.y ?? visual.y) - visual.y);
    const w = part.w ?? selected.w;
    const h = selected.h + ((part.h ?? visual.h) - visual.h);
    const key = part.x !== undefined ? 'x' : part.y !== undefined ? 'y' : part.w !== undefined ? 'w' : 'h';
    commit(placeGeometry(template, selected.id, { x, y, w, h }), `geom:${selected.id}:${key}`);
  };

  const apiRef = useRef({
    locked,
    undo,
    redo,
    removeSelected,
    nudge,
    fitPaper,
    zoomBy,
    clear: () => {
      setEditingTextId(null);
      setSelectedId(null);
    },
    duplicate: () => {
      if (selected) applyInsert(duplicateItem(template, selected.id));
    },
    hasSelection: selected !== null,
  });
  apiRef.current = {
    locked,
    undo,
    redo,
    removeSelected,
    nudge,
    fitPaper,
    zoomBy,
    clear: () => {
      setEditingTextId(null);
      setSelectedId(null);
    },
    duplicate: () => {
      if (selected) applyInsert(duplicateItem(template, selected.id));
    },
    hasSelection: selected !== null,
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const node = event.target as HTMLElement | null;
      const tag = node?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (node?.isContentEditable) return;
      const root = rootRef.current;
      const inDesigner = Boolean(node && root?.contains(node));
      const onBody = node === document.body || node === document.documentElement;
      if (!inDesigner && !onBody) return;
      const api = apiRef.current;
      if (api.locked) return;
      const key = event.key.toLowerCase();
      if (event.ctrlKey || event.metaKey) {
        if (key === 'z') {
          event.preventDefault();
          if (event.shiftKey) api.redo();
          else api.undo();
        } else if (key === 'y') {
          event.preventDefault();
          api.redo();
        } else if (inDesigner && key === 'd') {
          event.preventDefault();
          api.duplicate();
        } else if (inDesigner && (event.key === '=' || event.key === '+')) {
          event.preventDefault();
          api.zoomBy(1);
        } else if (inDesigner && event.key === '-') {
          event.preventDefault();
          api.zoomBy(-1);
        } else if (inDesigner && event.key === '0') {
          event.preventDefault();
          api.fitPaper();
        }
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        api.clear();
        return;
      }
      if (!api.hasSelection) return;
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        api.removeSelected();
        return;
      }
      const step = event.shiftKey ? 5 : 1;
      const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
      if (!delta) return;
      event.preventDefault();
      api.nudge(delta[0], delta[1]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const id = pendingScroll.current;
    if (!id) return;
    pendingScroll.current = null;
    const node = paperRef.current?.querySelector<HTMLElement>(`[data-item-id="${id}"]`);
    if (typeof node?.scrollIntoView === 'function') node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [template]);

  useEffect(() => {
    if (!selectedId || locked || editingTextId) {
      setArmHandles(false);
      return;
    }
    // 等这次点击的鼠标松开，再装拖动手柄，避免松手被当成一次拖动。
    const frame = window.requestAnimationFrame(() => setArmHandles(true));
    return () => {
      window.cancelAnimationFrame(frame);
      setArmHandles(false);
    };
  }, [selectedId, locked, editingTextId]);

  useLayoutEffect(() => {
    const root = paperRef.current;
    if (!selectedId || !root || locked || editingTextId) {
      setTarget((current) => (current === null ? current : null));
      setGuides((current) => (current.length === 0 ? current : []));
      return;
    }
    const el = root.querySelector<HTMLElement>(`[data-item-id="${selectedId}"]`);
    const nextGuides = [...root.querySelectorAll<HTMLElement>('[data-item-id]')].filter((node) => node.dataset.itemId !== selectedId);
    setTarget((current) => (current === el ? current : el));
    setGuides((current) => (
      current.length === nextGuides.length && current.every((node, index) => node === nextGuides[index]) ? current : nextGuides
    ));
    moveableRef.current?.updateRect();
  }, [selectedId, template, locked, pxPerMm, editingTextId]);

  const box = contentBox(template);

  const applyDrag = (left: number, top: number, width: number, height: number) => {
    if (!selected) return;
    const seen = placed.find((entry) => entry.item.id === selected.id);
    if (!seen) return;
    commit(placeGeometry(template, selected.id, {
      x: roundMm(left / pxPerMm, snap),
      y: roundMm(selected.y + top / pxPerMm - seen.y, snap),
      w: roundMm(width / pxPerMm, snap),
      h: roundMm(selected.h + height / pxPerMm - seen.h, snap),
    }));
  };

  const beginInsertDrag = (event: ReactDragEvent, spec: InsertSpec) => {
    insertDrag.current = spec;
    event.dataTransfer.setData(INSERT_MIME, JSON.stringify(spec));
    event.dataTransfer.setData('text/plain', 'print-insert');
    event.dataTransfer.effectAllowed = 'copy';
  };

  const endInsertDrag = () => {
    insertDrag.current = null;
    setDropHot(false);
  };

  const onSheetDragOver = (event: ReactDragEvent) => {
    if (!insertDrag.current || locked) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    if (!dropHot) setDropHot(true);
  };

  const onSheetDrop = (event: ReactDragEvent) => {
    const spec = parseSpec(event.dataTransfer.getData(INSERT_MIME)) ?? insertDrag.current;
    endInsertDrag();
    if (!spec || locked || !paperRef.current) return;
    event.preventDefault();
    const rect = paperRef.current.getBoundingClientRect();
    const point = storedAt(template, doc, (event.clientX - rect.left) / pxPerMm, (event.clientY - rect.top) / pxPerMm);
    applyInsert(insertSpec(template, spec, { x: roundMm(point.x, snap), y: roundMm(point.y, snap) }));
  };

  const choose = (id: string | null) => {
    setSelectedId(id);
    if (id !== editingTextId) setEditingTextId(null);
    hostRef.current?.focus();
  };

  const overlay: ReactNode = editing && editing.type === 'text' && editingVisual ? (
    <textarea
      data-editor-overlay=""
      aria-label="纸上文字"
      value={editing.text}
      autoFocus
      maxLength={200}
      spellCheck={false}
      style={{
        position: 'absolute',
        left: editing.x * pxPerMm,
        top: editingVisual.y * pxPerMm,
        width: Math.max(editing.w * pxPerMm, 24),
        height: Math.max(editingVisual.h * pxPerMm, 22),
        zIndex: 5,
        boxSizing: 'border-box',
        resize: 'none',
        border: '1.5px solid #e6b325',
        borderRadius: 0,
        background: '#fffef8',
        color: '#171717',
        fontFamily: 'inherit',
        fontSize: editing.fontSize,
        fontWeight: editing.bold ? 600 : 400,
        textAlign: editing.align,
        lineHeight: 1.35,
        padding: '0 2px',
        margin: 0,
        overflow: 'auto',
      }}
      onMouseDown={(event) => event.stopPropagation()}
      onBlur={() => setEditingTextId(null)}
      onChange={(event) => commit(replaceItem(template, { ...editing, text: event.target.value }), `text:${editing.id}`)}
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
          event.preventDefault();
          event.stopPropagation();
          if (event.shiftKey) redo();
          else undo();
          return;
        }
        if (event.key === 'Escape' || (event.key === 'Enter' && !event.shiftKey)) {
          event.preventDefault();
          event.stopPropagation();
          setEditingTextId(null);
          hostRef.current?.focus();
        }
      }}
    />
  ) : null;

  const status = selected && visual
    ? `${itemKindLabel(selected)} · ${itemName(selected, template.kind)} · X ${mmText(selected.x)}  Y ${mmText(visual.y)} · ${mmText(selected.w)} × ${mmText(visual.h)} mm`
    : '未选中。把左边的字段拖到纸上，或点一下加在末尾。双击文字直接改。';

  return (
    <div className="print-designer" ref={rootRef}>
      <div className="print-toolbar" role="toolbar" aria-label="版式工具">
        <div className="print-tool-group">
          <span className="print-tool-label">纸张</span>
          <Select
            aria-label="纸张"
            style={{ width: 168 }}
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
          <NumberField name="纸张宽度" value={template.paper.widthMm} min={10} max={500} disabled={locked} onChange={(widthMm) => commit(setPaper(template, { widthMm }), 'paper-w')} />
          <span className="print-tool-label">×</span>
          <NumberField name="纸张高度" value={template.paper.heightMm} min={10} max={500} disabled={locked} onChange={(heightMm) => commit(setPaper(template, { heightMm }), 'paper-h')} />
          <span className="print-tool-label">mm</span>
          <span className="print-tool-label">{isLabelKind(template.kind) ? '内边距' : '页边距'}</span>
          <NumberField name="边距" value={template.paper.marginMm} min={0} max={40} disabled={locked} onChange={(marginMm) => commit(setPaper(template, { marginMm }), 'paper-m')} />
          {isLabelKind(template.kind) ? (
            <>
              <span className="print-tool-label">每行</span>
              <NumberField name="每行张数" value={template.columns} min={1} max={6} disabled={locked} onChange={(columns) => commit(setPaper(template, {}, columns), 'paper-cols')} />
            </>
          ) : null}
        </div>
        <span className="print-tool-sep" aria-hidden />
        <div className="print-tool-group">
          <span className="print-tool-label">视图</span>
          <Button size="small" disabled={locked || pxPerMm <= 1.6} onClick={() => zoomBy(-1)}>缩小</Button>
          <span className="print-zoom" aria-label="缩放比例">{zoomPct}%</span>
          <Button size="small" disabled={locked || pxPerMm >= 12} onClick={() => zoomBy(1)}>放大</Button>
          <Button size="small" disabled={locked} onClick={fitPaper}>适应</Button>
          <Button size="small" type={grid ? 'primary' : 'default'} aria-pressed={grid} disabled={locked} onClick={() => setGrid((value) => !value)}>网格</Button>
          <Button size="small" type={snap ? 'primary' : 'default'} aria-pressed={snap} disabled={locked} title="拖动时贴到 1 毫米" onClick={() => setSnap((value) => !value)}>吸附</Button>
        </div>
        <span className="print-tool-sep" aria-hidden />
        <div className="print-tool-group">
          <Button size="small" disabled={locked || pastCount === 0} onClick={undo}>撤销</Button>
          <Button size="small" disabled={locked || futureCount === 0} onClick={redo}>重做</Button>
        </div>
      </div>
      <div className="print-designer-body">
        <div className="print-palette">
          <div className="print-side-label">元件</div>
          <div className="print-side-hint">拖到纸上，或点一下加在末尾</div>
          <DragRow
            name="加文字字段"
            mark="文"
            visible="文字字段"
            disabled={locked || !nextField}
            spec={nextField ? { op: 'field', fieldId: nextField } : null}
            onInsert={() => {
              if (nextField) applyInsert(addDocField(template, nextField));
            }}
            onDragStart={beginInsertDrag}
            onDragEnd={endInsertDrag}
          />
          <DragRow
            name="加固定文字"
            mark="字"
            visible="固定文字"
            disabled={locked}
            spec={{ op: 'text' }}
            onInsert={() => applyInsert(addStaticText(template))}
            onDragStart={beginInsertDrag}
            onDragEnd={endInsertDrag}
          />
          <DragRow
            name="加条码"
            mark="码"
            visible="条码"
            disabled={locked}
            spec={{ op: 'barcode', symbology: 'code128' }}
            onInsert={() => applyInsert(addBarcode(template, 'code128'))}
            onDragStart={beginInsertDrag}
            onDragEnd={endInsertDrag}
          />
          <DragRow
            name="加二维码"
            mark="QR"
            visible="二维码"
            disabled={locked}
            spec={{ op: 'barcode', symbology: 'qr' }}
            onInsert={() => applyInsert(addBarcode(template, 'qr'))}
            onDragStart={beginInsertDrag}
            onDragEnd={endInsertDrag}
          />
          {lineFields.length > 0 ? (
            <DragRow
              name="加明细表"
              mark="表"
              visible="明细表"
              disabled={locked}
              spec={{ op: 'table' }}
              onInsert={() => applyInsert(addTable(template))}
              onDragStart={beginInsertDrag}
              onDragEnd={endInsertDrag}
            />
          ) : null}
          <DragRow
            name="加横线"
            mark="线"
            visible="横线"
            disabled={locked}
            spec={{ op: 'line' }}
            onInsert={() => applyInsert(addLine(template))}
            onDragStart={beginInsertDrag}
            onDragEnd={endInsertDrag}
          />
          <div className="print-side-label">单据字段</div>
          {docFields.map((field) => {
            const used = fieldOnPaper(template, field.id);
            return (
              <DragRow
                key={field.id}
                name={field.label}
                mark="拖"
                visible={field.label}
                used={used}
                disabled={locked}
                spec={{ op: 'field', fieldId: field.id }}
                onInsert={() => applyInsert(addDocField(template, field.id))}
                onDragStart={beginInsertDrag}
                onDragEnd={endInsertDrag}
              />
            );
          })}
        </div>
        <div className="print-stage">
          <div className="print-desk" ref={deskRef}>
            <div className={dropHot ? 'print-frame is-drop' : 'print-frame'} style={{ width: paperW + RULER }}>
              <div className="print-ruler-corner" aria-hidden />
              <Ruler axis="x" lengthPx={paperW} pxPerMm={pxPerMm} />
              <Ruler axis="y" lengthPx={paperPxH} pxPerMm={pxPerMm} />
              <div
                ref={hostRef}
                className="print-sheet-host"
                tabIndex={-1}
                style={{ marginLeft: RULER, marginTop: RULER }}
                onMouseDown={() => hostRef.current?.focus()}
                onDragOver={onSheetDragOver}
                onDrop={onSheetDrop}
                onDoubleClick={(event) => {
                  if (locked) return;
                  const host = (event.target as HTMLElement).closest<HTMLElement>('[data-item-id]');
                  const id = host?.dataset.itemId;
                  if (!id) return;
                  const item = template.items.find((entry) => entry.id === id);
                  if (item?.type !== 'text') return;
                  event.preventDefault();
                  setSelectedId(id);
                  setEditingTextId(id);
                }}
              >
                <PaperFace
                  template={template}
                  doc={doc}
                  pxPerMm={pxPerMm}
                  selectedId={selectedId}
                  onSelect={locked ? undefined : choose}
                  testId="print-layout-preview"
                  paperRef={paperRef}
                  grid={grid}
                  overlay={overlay}
                  onTableChange={locked ? undefined : (next) => commit(replaceItem(template, next))}
                />
                {target && armHandles && !locked && !editingTextId ? (
                  <Moveable
                    ref={moveableRef}
                    target={target}
                    rootContainer={paperRef}
                    draggable
                    resizable
                    snappable
                    snapThreshold={4}
                    {...(snap ? { snapGridWidth: pxPerMm, snapGridHeight: pxPerMm } : {})}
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
                      const seen = placed.find((entry) => entry.item.id === selected.id);
                      if (!seen) return;
                      const moved = Math.abs(lastEvent.left - selected.x * pxPerMm) + Math.abs(lastEvent.top - seen.y * pxPerMm);
                      if (moved < 1) return;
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
            </div>
          </div>
          <div className="print-status">
            <span>{status}</span>
            <span>方向键 1 mm，Shift 5 mm · Delete 删除 · Ctrl+Z 撤销</span>
          </div>
        </div>
        <div className="print-props">
          {selected && visual ? (
            <>
              <div className="print-inspector-head">
                <div>
                  <div className="print-inspector-kicker">{itemKindLabel(selected)}</div>
                  <div>{itemName(selected, template.kind)}</div>
                </div>
                <Space size={4}>
                  <Button size="small" disabled={locked} onClick={() => applyInsert(duplicateItem(template, selected.id))}>
                    复制
                  </Button>
                  <Button
                    size="small"
                    disabled={locked || template.items[template.items.length - 1]?.id === selected.id}
                    onClick={() => commit(bringToFront(template, selected.id))}
                  >
                    置于顶层
                  </Button>
                </Space>
              </div>
              <div className="print-align" role="group" aria-label="对齐">
                <Button size="small" disabled={locked} onClick={() => commit(alignItem(template, selected.id, 'left'))}>靠左</Button>
                <Button size="small" disabled={locked} onClick={() => commit(alignItem(template, selected.id, 'center'))}>居中</Button>
                <Button size="small" disabled={locked} onClick={() => commit(alignItem(template, selected.id, 'right'))}>靠右</Button>
                <Button size="small" disabled={locked} onClick={() => commit(alignItem(template, selected.id, 'top'))}>靠上</Button>
                <Button size="small" disabled={locked} onClick={() => commit(alignItem(template, selected.id, 'fill'))}>铺满</Button>
              </div>
              <GeomGrid
                x={roundMm(selected.x, false)}
                y={roundMm(visual.y, false)}
                w={roundMm(selected.w, false)}
                h={roundMm(visual.h, false)}
                minH={selected.type === 'line' ? 0.2 : 4}
                locked={locked}
                onPatch={patchGeom}
              />
              {selected.type === 'text' ? (
                <TextProps
                  item={selected}
                  kind={template.kind}
                  locked={locked}
                  onChange={(next) => commit(replaceItem(template, next))}
                  onDraft={(next, key) => commit(replaceItem(template, next), key)}
                />
              ) : null}
              {selected.type === 'barcode' ? (
                <BarcodeProps item={selected} kind={template.kind} locked={locked} onChange={(next) => commit(replaceItem(template, next))} />
              ) : null}
              {selected.type === 'line' ? <Typography.Text type="secondary">横线。左右拉边改长短。</Typography.Text> : null}
              <Button size="small" danger disabled={locked} onClick={removeSelected}>
                删除这块
              </Button>
            </>
          ) : (
            <Typography.Text type="secondary">点纸上的一块，右边改位置和内容。</Typography.Text>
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
            <Button size="small" disabled={locked} onClick={() => choose(table.id)}>
              调整明细列
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function DragRow({
  name,
  mark,
  visible,
  used,
  disabled,
  spec,
  onInsert,
  onDragStart,
  onDragEnd,
}: {
  name: string;
  mark: string;
  visible: string;
  used?: boolean;
  disabled: boolean;
  spec: InsertSpec | null;
  onInsert: () => void;
  onDragStart: (event: ReactDragEvent, spec: InsertSpec) => void;
  onDragEnd: () => void;
}) {
  const skipClick = useRef(false);
  return (
    <button
      type="button"
      className={used ? 'print-tool is-used' : 'print-tool'}
      aria-label={name}
      title={used ? '已经在纸上。再拖一次会再放一块' : '拖到纸上，或点一下加在末尾'}
      disabled={disabled}
      draggable={!disabled && spec !== null}
      onDragStart={(event) => {
        if (!spec) {
          event.preventDefault();
          return;
        }
        onDragStart(event, spec);
      }}
      onDragEnd={() => {
        skipClick.current = true;
        onDragEnd();
        window.setTimeout(() => {
          skipClick.current = false;
        }, 0);
      }}
      onClick={() => {
        if (skipClick.current) return;
        onInsert();
      }}
    >
      <span className="print-tool-mark" aria-hidden>{mark}</span>
      <span className="print-tool-name">{visible}</span>
    </button>
  );
}

function GeomGrid({
  x,
  y,
  w,
  h,
  minH,
  locked,
  onPatch,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  minH: number;
  locked: boolean;
  onPatch: (part: Partial<{ x: number; y: number; w: number; h: number }>) => void;
}) {
  return (
    <div className="print-geom">
      <label className="print-geom-field">
        <span>X</span>
        <NumberField name="横坐标" value={x} min={-20} max={500} step={0.5} precision={1} fluid disabled={locked} onChange={(next) => onPatch({ x: next })} />
      </label>
      <label className="print-geom-field">
        <span>Y</span>
        <NumberField name="纵坐标" value={y} min={-20} max={500} step={0.5} precision={1} fluid disabled={locked} onChange={(next) => onPatch({ y: next })} />
      </label>
      <label className="print-geom-field">
        <span>宽</span>
        <NumberField name="宽度" value={w} min={4} max={500} step={0.5} precision={1} fluid disabled={locked} onChange={(next) => onPatch({ w: next })} />
      </label>
      <label className="print-geom-field">
        <span>高</span>
        <NumberField name="高度" value={h} min={minH} max={500} step={0.5} precision={1} fluid disabled={locked} onChange={(next) => onPatch({ h: next })} />
      </label>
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
  step = 1,
  precision = 0,
  fluid = false,
}: {
  name: string;
  value: number;
  min: number;
  max: number;
  disabled: boolean;
  onChange: (value: number) => void;
  step?: number;
  precision?: number;
  fluid?: boolean;
}) {
  return (
    <InputNumber
      aria-label={name}
      min={min}
      max={max}
      step={step}
      precision={precision}
      disabled={disabled}
      value={value}
      onChange={(next) => {
        if (typeof next === 'number') onChange(next);
      }}
      style={{ width: fluid ? '100%' : 72 }}
    />
  );
}

function TextProps({
  item,
  kind,
  locked,
  onChange,
  onDraft,
}: {
  item: TextItem;
  kind: PrintTemplate['kind'];
  locked: boolean;
  onChange: (next: TextItem) => void;
  /** 连续输入并成一步撤销。key 相同的一串改动只记一次 */
  onDraft: (next: TextItem, key: string) => void;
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
        onChange={(event) => onDraft({ ...item, text: event.target.value }, `text:${item.id}`)}
      />
      <Typography.Text type="secondary">{'{字段} 会换成单据上的值，例如 {orderNo}。'}</Typography.Text>
      <Space wrap size={8}>
        <NumberField name="字号" value={item.fontSize} min={6} max={72} disabled={locked} onChange={(fontSize) => onDraft({ ...item, fontSize }, `font:${item.id}`)} />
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
        顺序即从左到右。拖 ⋮⋮ 或表头换位置，表头右缘改列宽。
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

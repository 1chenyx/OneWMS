import { useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode, type Ref } from 'react';
import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import type { BarcodeItem, DesignItem, PlacedItem, PrintDoc, PrintTemplate, TableItem, TextItem } from '../lib/print-template';
import {
  isLabelKind,
  patternIsEmpty,
  placeItems,
  renderPattern,
  reorderColumns,
  setColumnWidths,
  sortLines,
  visibleColumns,
} from '../lib/print-template';
import { printTd, printTh } from './table-style';

/**
 * 按版式把一份已经填好的单据或标签画出来。预览、编辑器和真正打印用同一份。
 * pxPerMm 有值时按像素排，给拖拽用；没有时按毫米排，打印才是 1:1。
 */

const PAPER_FONT = '"IBM Plex Sans", "Segoe UI", "Microsoft YaHei", sans-serif';

function textOf(item: TextItem, doc: PrintDoc): string {
  if (item.hideEmpty && patternIsEmpty(item.text, doc.fields)) return '';
  return renderPattern(item.text, doc.fields);
}

function BarcodeMark({ item, value }: { item: BarcodeItem; value: string }) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (item.symbology !== 'code128') return;
    const svg = svgRef.current;
    if (!svg) return;
    try {
      while (svg.firstChild) svg.removeChild(svg.firstChild);
      JsBarcode(svg, value, {
        format: 'CODE128',
        displayValue: item.showValue,
        width: 1.4,
        height: Math.max(14, item.h * 2),
        fontSize: 10,
        lineColor: '#000',
        margin: 0,
        textMargin: 1,
      });
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, [item.symbology, item.showValue, item.h, value]);

  useEffect(() => {
    if (item.symbology !== 'qr') return;
    let alive = true;
    QRCode.toDataURL(value, { margin: 0, width: 240, errorCorrectionLevel: 'M' })
      .then((url) => {
        if (alive) {
          setQrUrl(url);
          setError(null);
        }
      })
      .catch((caught: unknown) => {
        if (alive) setError(caught instanceof Error ? caught.message : String(caught));
      });
    return () => {
      alive = false;
    };
  }, [item.symbology, value]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', maxWidth: '100%', maxHeight: '100%' }}>
      {error ? <div style={{ fontSize: 10, color: '#cf1322' }}>码生成失败：{error}</div> : null}
      {item.symbology === 'code128' ? (
        <svg ref={svgRef} style={{ maxWidth: '100%', height: 'auto', display: error ? 'none' : undefined }} />
      ) : qrUrl ? (
        <img src={qrUrl} alt={value} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
      ) : null}
      {item.showValue && item.symbology === 'qr' ? (
        <div style={{ fontSize: 9, fontFamily: 'monospace', lineHeight: 1.2 }}>{value}</div>
      ) : null}
    </div>
  );
}

function TableView({
  item,
  doc,
  live,
  onChange,
  onActivate,
}: {
  item: TableItem;
  doc: PrintDoc;
  /** 编辑器里的表：拖表头换列，拖表头右缘改列宽 */
  live?: boolean;
  onChange?: (next: TableItem) => void;
  onActivate?: () => void;
}) {
  const lines = sortLines(item, doc.lines);
  const columns = visibleColumns(item, lines);
  const total = item.totalField ? doc.totals[item.totalField] ?? '' : '';
  const resizeCleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => resizeCleanup.current?.(), []);
  if (columns.length === 0 && !total) return null;

  const beginResize = (event: ReactMouseEvent, index: number) => {
    if (!onChange || index < 0 || index >= columns.length - 1) return;
    const table = (event.currentTarget as HTMLElement).closest('table');
    if (!table) return;
    const originalLayout = table.style.tableLayout;
    table.style.tableLayout = 'fixed';
    const ths = [...table.querySelectorAll<HTMLTableCellElement>('th')];
    const tableWidth = table.getBoundingClientRect().width || 1;
    const startWidths = ths.map((el) => el.getBoundingClientRect().width);
    const originalWidths = ths.map((el) => el.style.width);
    const startX = event.clientX;
    const apply = (clientX: number) => {
      const widths = startWidths.slice();
      const min = 18;
      const pair = widths[index]! + widths[index + 1]!;
      widths[index] = Math.min(pair - min, Math.max(min, startWidths[index]! + clientX - startX));
      widths[index + 1] = pair - widths[index]!;
      const pct = widths.map((width) => (width / tableWidth) * 100);
      ths.forEach((el, i) => {
        el.style.width = `${pct[i]}%`;
      });
      return pct;
    };
    const move = (ev: MouseEvent) => apply(ev.clientX);
    const up = (ev: MouseEvent) => {
      resizeCleanup.current?.();
      if (Math.abs(ev.clientX - startX) < 2) {
        table.style.tableLayout = originalLayout;
        ths.forEach((el, i) => {
          el.style.width = originalWidths[i] ?? '';
        });
        return;
      }
      const pct = apply(ev.clientX);
      const byField: Record<string, number> = {};
      ths.forEach((el, i) => {
        const field = el.getAttribute('data-field');
        if (field) byField[field] = Math.round(pct[i] ?? 0);
      });
      onChange(setColumnWidths(item, byField));
    };
    resizeCleanup.current?.();
    resizeCleanup.current = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      resizeCleanup.current = null;
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  return (
    <div>
      {columns.length > 0 ? (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: item.fontSize, tableLayout: columns.some((column) => column.width > 0) ? 'fixed' : undefined }}>
          <thead>
            <tr>
              {columns.map((column, index) => (
                <th
                  key={column.field}
                  data-field={column.field}
                  data-col-grip={live ? '' : undefined}
                  draggable={live || undefined}
                  title={live ? '拖动换到这一列的位置，右缘改列宽' : undefined}
                  style={{
                    ...printTh,
                    textAlign: column.align,
                    width: column.width > 0 ? `${column.width}%` : undefined,
                    position: live ? 'relative' : undefined,
                    cursor: live ? 'grab' : undefined,
                  }}
                  onMouseDown={
                    live
                      ? (event) => {
                          event.stopPropagation();
                          onActivate?.();
                        }
                      : undefined
                  }
                  onDragStart={
                    live
                      ? (event) => {
                          event.stopPropagation();
                          event.dataTransfer.setData('application/x-print-column', column.field);
                          event.dataTransfer.setData('text/plain', column.field);
                          event.dataTransfer.effectAllowed = 'move';
                        }
                      : undefined
                  }
                  onDragOver={
                    live
                      ? (event) => {
                          event.preventDefault();
                          event.stopPropagation();
                        }
                      : undefined
                  }
                  onDrop={
                    live && onChange
                      ? (event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          const from = event.dataTransfer.getData('application/x-print-column') || event.dataTransfer.getData('text/plain');
                          if (from) onChange(reorderColumns(item, from, column.field));
                        }
                      : undefined
                  }
                >
                  {column.heading}
                  {live && index < columns.length - 1 ? (
                    <span
                      data-col-resize=""
                      aria-hidden
                      onMouseDown={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        onActivate?.();
                        beginResize(event, index);
                      }}
                      style={{ position: 'absolute', top: 0, right: -3, width: 6, height: '100%', cursor: 'col-resize', zIndex: 2 }}
                    />
                  ) : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.length === 0 ? (
              <tr>
                <td style={printTd} colSpan={columns.length}>
                  没有明细
                </td>
              </tr>
            ) : (
              lines.map((line, index) => (
                <tr key={index}>
                  {columns.map((column) => (
                    <td key={column.field} style={{ ...printTd, textAlign: column.align }}>
                      {line[column.field] || '-'}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      ) : null}
      {total ? (
        <div style={{ marginTop: 8, fontSize: item.fontSize, textAlign: 'right' }}>
          {item.totalLabel || '合计'}：{total}
        </div>
      ) : null}
    </div>
  );
}

function ItemBody({
  item,
  doc,
  editing,
  onTableChange,
  onActivate,
}: {
  item: DesignItem;
  doc: PrintDoc;
  editing: boolean;
  onTableChange?: (next: TableItem) => void;
  onActivate?: () => void;
}) {
  if (item.type === 'line') {
    return <div style={{ borderTop: '0.3mm solid #000', width: '100%', marginTop: '30%' }} />;
  }
  if (item.type === 'text') {
    const text = textOf(item, doc);
    if (!text) return null;
    return (
      <div
        style={{
          fontSize: item.fontSize,
          fontWeight: item.bold ? 600 : 400,
          textAlign: item.align,
          lineHeight: 1.35,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
        }}
      >
        {text}
      </div>
    );
  }
  if (item.type === 'barcode') {
    const value = doc.fields[item.field] ?? '';
    if (!value) return editing ? <div style={{ fontSize: 10, color: '#8c8c8c' }}>条码</div> : null;
    return <BarcodeMark item={item} value={value} />;
  }
  const lines = sortLines(item, doc.lines);
  const columns = visibleColumns(item, lines);
  if (columns.length === 0 && !(item.totalField && doc.totals[item.totalField])) {
    return editing ? <div style={{ fontSize: 12, color: '#8c8c8c' }}>明细表</div> : null;
  }
  return <TableView item={item} doc={doc} live={editing && Boolean(onTableChange)} onChange={onTableChange} onActivate={onActivate} />;
}

function boxStyle(placed: PlacedItem, pxPerMm: number | undefined): CSSProperties {
  const { item, y, h } = placed;
  const unit = (mm: number) => (pxPerMm ? `${mm * pxPerMm}px` : `${mm}mm`);
  return {
    position: 'absolute',
    left: unit(item.x),
    top: unit(y),
    width: unit(item.w),
    height: unit(h),
    boxSizing: 'border-box',
    overflow: 'hidden',
    userSelect: 'none',
    cursor: pxPerMm ? 'move' : undefined,
  };
}

function editorGrid(pxPerMm: number): CSSProperties {
  const fine = `${pxPerMm * 5}px ${pxPerMm * 5}px`;
  const coarse = `${pxPerMm * 10}px ${pxPerMm * 10}px`;
  return {
    backgroundImage: [
      'linear-gradient(to right, rgba(23, 23, 23, 0.07) 1px, transparent 1px)',
      'linear-gradient(to bottom, rgba(23, 23, 23, 0.07) 1px, transparent 1px)',
      'linear-gradient(to right, rgba(23, 23, 23, 0.16) 1px, transparent 1px)',
      'linear-gradient(to bottom, rgba(23, 23, 23, 0.16) 1px, transparent 1px)',
    ].join(','),
    backgroundSize: [fine, fine, coarse, coarse].join(','),
  };
}

export function PaperFace({
  template,
  doc,
  pxPerMm,
  selectedId,
  onSelect,
  testId,
  paperRef,
  labelCell,
  onTableChange,
  grid,
  overlay,
}: {
  template: PrintTemplate;
  doc: PrintDoc;
  pxPerMm?: number;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  testId?: string;
  paperRef?: Ref<HTMLDivElement>;
  /** 标签打印格子。编辑器里的纸不带这个类 */
  labelCell?: boolean;
  /** 编辑器里改明细列。打印不传 */
  onTableChange?: (next: TableItem) => void;
  /** 编辑器里的 5 mm 网格。打印不传 */
  grid?: boolean;
  /** 盖在纸上的编辑层，例如双击后的文字框。打印不传 */
  overlay?: ReactNode;
}) {
  const placed = placeItems(template, doc);
  const unit = (mm: number) => (pxPerMm ? `${mm * pxPerMm}px` : `${mm}mm`);
  const editing = Boolean(onSelect);
  const bottom = placed.reduce((max, entry) => Math.max(max, entry.y + entry.h), 0);
  const pageH = Math.max(template.paper.heightMm, bottom + template.paper.marginMm);
  return (
    <div
      ref={paperRef}
      data-testid={testId}
      className={labelCell ? 'label-cell' : undefined}
      onMouseDown={
        onSelect
          ? (event) => {
              if ((event.target as HTMLElement).closest('[data-editor-overlay]')) return;
              onSelect(null);
            }
          : undefined
      }
      style={{
        position: 'relative',
        width: unit(template.paper.widthMm),
        height: labelCell || pxPerMm ? unit(pageH) : undefined,
        minHeight: unit(pageH),
        boxSizing: 'border-box',
        backgroundColor: '#fff',
        color: '#000',
        fontFamily: PAPER_FONT,
        boxShadow: pxPerMm ? '0 8px 24px rgba(23, 23, 23, 0.12)' : undefined,
        border: labelCell && !pxPerMm ? '1px dashed #d9d9d9' : undefined,
        flex: 'none',
        ...(grid && pxPerMm ? editorGrid(pxPerMm) : null),
      }}
    >
      {pxPerMm ? (
        <div
          style={{
            position: 'absolute',
            left: unit(template.paper.marginMm),
            top: unit(template.paper.marginMm),
            right: unit(template.paper.marginMm),
            bottom: unit(template.paper.marginMm),
            border: '1px dashed rgba(23, 23, 23, 0.28)',
            pointerEvents: 'none',
          }}
        />
      ) : null}
      {placed.map((entry) => (
        <div
          key={entry.item.id}
          data-item-id={entry.item.id}
          className={pxPerMm ? (selectedId === entry.item.id ? 'print-block is-selected' : 'print-block') : undefined}
          style={boxStyle(entry, pxPerMm)}
          onMouseDown={
            onSelect
              ? (event) => {
                  event.stopPropagation();
                  onSelect(entry.item.id);
                }
              : undefined
          }
        >
          <ItemBody
            item={entry.item}
            doc={doc}
            editing={editing}
            onTableChange={onTableChange}
            onActivate={onSelect ? () => onSelect(entry.item.id) : undefined}
          />
        </div>
      ))}
      {overlay}
    </div>
  );
}

export function DocumentSheet({ template, doc }: { template: PrintTemplate; doc: PrintDoc }) {
  return <PaperFace template={template} doc={doc} />;
}

export function LabelSheet({ template, doc }: { template: PrintTemplate; doc: PrintDoc }) {
  return <PaperFace template={template} doc={doc} labelCell={isLabelKind(template.kind)} />;
}

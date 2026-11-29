import { useEffect, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import type { BarcodeBlock, PrintBlock, PrintDoc, PrintTemplate, TableBlock, TextBlock } from '../lib/print-template';
import { printTd, printTh } from './table-style';

/**
 * 按版式把一份已经填好的单据或标签画出来。预览和真正打印用同一份。
 */

function textOf(block: TextBlock, doc: PrintDoc): string {
  if (!block.field) return block.text;
  const value = doc.fields[block.field] ?? '';
  if (!value && block.hideEmpty) return '';
  if (!block.showLabel) return value;
  const label = block.label || block.field;
  return value ? `${label}：${value}` : '';
}

function sortedLines(block: TableBlock, lines: Record<string, string>[]): Record<string, string>[] {
  if (!block.sortField) return lines;
  const field = block.sortField;
  return [...lines].sort((a, b) => (a[field] ?? '').localeCompare(b[field] ?? ''));
}

function visibleColumns(block: TableBlock, lines: Record<string, string>[]) {
  return block.columns.filter((column) => {
    if (!column.hideEmpty) return true;
    return lines.some((line) => (line[column.field] ?? '').trim() !== '');
  });
}

function BarcodeMark({ block, value }: { block: BarcodeBlock; value: string }) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (block.symbology !== 'code128') return;
    const svg = svgRef.current;
    if (!svg) return;
    try {
      while (svg.firstChild) svg.removeChild(svg.firstChild);
      JsBarcode(svg, value, {
        format: 'CODE128',
        displayValue: block.showValue,
        width: 1.4,
        height: Math.max(14, block.heightMm * 2),
        fontSize: 10,
        lineColor: '#000',
        margin: 0,
        textMargin: 1,
      });
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, [block.symbology, block.showValue, block.heightMm, value]);

  useEffect(() => {
    if (block.symbology !== 'qr') return;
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
  }, [block.symbology, value]);

  const justify = block.align === 'right' ? 'flex-end' : block.align === 'center' ? 'center' : 'flex-start';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: justify, maxWidth: '100%' }}>
      {error ? <div style={{ fontSize: 10, color: '#cf1322' }}>码生成失败：{error}</div> : null}
      {block.symbology === 'code128' ? (
        <svg ref={svgRef} style={{ maxWidth: '100%', height: 'auto', display: error ? 'none' : undefined }} />
      ) : qrUrl ? (
        <img
          src={qrUrl}
          alt={value}
          style={{ width: `${block.heightMm}mm`, height: `${block.heightMm}mm`, maxWidth: '100%' }}
        />
      ) : null}
      {block.showValue && block.symbology === 'qr' ? (
        <div style={{ fontSize: 9, fontFamily: 'monospace', lineHeight: 1.2 }}>{value}</div>
      ) : null}
    </div>
  );
}

function TableView({ block, doc }: { block: TableBlock; doc: PrintDoc }) {
  const lines = sortedLines(block, doc.lines);
  const columns = visibleColumns(block, lines);
  const total = block.totalField ? doc.totals[block.totalField] ?? '' : '';
  if (columns.length === 0 && !total) return null;
  return (
    <div>
      {columns.length > 0 ? (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: block.fontSize }}>
          <thead>
            <tr>
              {columns.map((column) => (
                <th
                  key={column.field}
                  style={{
                    ...printTh,
                    textAlign: column.align,
                    width: column.width > 0 ? `${column.width}%` : undefined,
                  }}
                >
                  {column.heading}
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
        <div style={{ marginTop: 8, fontSize: block.fontSize, textAlign: 'right' }}>
          {block.totalLabel || '合计'}：{total}
        </div>
      ) : null}
    </div>
  );
}

function BlockView({ block, doc }: { block: PrintBlock; doc: PrintDoc }) {
  if (block.type === 'spacer') return <div style={{ height: `${block.heightMm}mm` }} />;
  if (block.type === 'text') {
    const text = textOf(block, doc);
    if (!text) return null;
    return (
      <div
        style={{
          fontSize: block.fontSize,
          fontWeight: block.bold ? 600 : 400,
          textAlign: block.align,
          lineHeight: 1.45,
          whiteSpace: 'pre-wrap',
        }}
      >
        {text}
      </div>
    );
  }
  if (block.type === 'barcode') {
    const value = doc.fields[block.field] ?? '';
    if (!value) return null;
    return <BarcodeMark block={block} value={value} />;
  }
  return <TableView block={block} doc={doc} />;
}

function spanOf(block: PrintBlock): number {
  return block.type === 'text' ? block.span : 24;
}

/** 没内容的文字和条码不占格子，半行字段才会靠拢。 */
function blockVisible(block: PrintBlock, doc: PrintDoc): boolean {
  if (block.type === 'text') return textOf(block, doc) !== '';
  if (block.type === 'barcode') return (doc.fields[block.field] ?? '') !== '';
  return true;
}

export function TemplateBlocks({ template, doc }: { template: PrintTemplate; doc: PrintDoc }) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(24, minmax(0, 1fr))',
        columnGap: 8,
        rowGap: 2,
        alignItems: 'center',
      }}
    >
      {template.blocks.filter((block) => blockVisible(block, doc)).map((block) => (
        <div key={block.id} style={{ gridColumn: `span ${spanOf(block)}`, minWidth: 0 }}>
          <BlockView block={block} doc={doc} />
        </div>
      ))}
    </div>
  );
}

export function DocumentSheet({ template, doc }: { template: PrintTemplate; doc: PrintDoc }) {
  return (
    <div style={{ maxWidth: 720, color: '#000' }}>
      <TemplateBlocks template={template} doc={doc} />
    </div>
  );
}

export function LabelSheet({ template, doc }: { template: PrintTemplate; doc: PrintDoc }) {
  return (
    <div
      className="label-cell"
      style={{
        width: `${template.paper.widthMm}mm`,
        height: `${template.paper.heightMm}mm`,
        boxSizing: 'border-box',
        border: '1px dashed #d9d9d9',
        padding: `${template.paper.marginMm}mm`,
        overflow: 'hidden',
        background: '#fff',
        color: '#000',
      }}
    >
      <TemplateBlocks template={template} doc={doc} />
    </div>
  );
}

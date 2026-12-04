import { createElement, type ReactNode } from 'react';
import { isVideo, mediaUrl } from './media';

/**
 * 教程正文。只认我们自己写的那种子集：标题、段落、列表、引用、图片、站内跳转。
 * 不走 innerHTML。图片必须是 media 目录里的文件名，外链图片不加载。
 */

export type GuideBlock =
  | { kind: 'h'; level: 2 | 3; text: string }
  | { kind: 'p'; text: string }
  | { kind: 'ul'; items: string[] }
  | { kind: 'ol'; items: string[] }
  | { kind: 'quote'; text: string }
  | { kind: 'media'; alt: string; file: string };

const MEDIA_LINE = /^!\[([^\]]*)\]\(([A-Za-z0-9._-]+)\)\s*$/;

export function parseGuide(source: string): GuideBlock[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: GuideBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    if (line.trim() === '') {
      i += 1;
      continue;
    }
    const heading = /^(#{2,3})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push({ kind: 'h', level: heading[1]!.length === 2 ? 2 : 3, text: heading[2]!.trim() });
      i += 1;
      continue;
    }
    const media = MEDIA_LINE.exec(line.trim());
    if (media) {
      blocks.push({ kind: 'media', alt: media[1] ?? '', file: media[2] ?? '' });
      i += 1;
      continue;
    }
    if (line.startsWith('> ')) {
      const parts: string[] = [];
      while (i < lines.length && (lines[i] ?? '').startsWith('> ')) {
        parts.push((lines[i] ?? '').slice(2));
        i += 1;
      }
      blocks.push({ kind: 'quote', text: parts.join('\n') });
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i] ?? '')) {
        items.push((lines[i] ?? '').replace(/^[-*]\s+/, ''));
        i += 1;
      }
      blocks.push({ kind: 'ul', items });
      continue;
    }
    if (/^\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i] ?? '')) {
        items.push((lines[i] ?? '').replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push({ kind: 'ol', items });
      continue;
    }
    const parts: string[] = [line];
    i += 1;
    while (i < lines.length && (lines[i] ?? '').trim() !== '' && !isBlockStart(lines[i] ?? '')) {
      parts.push(lines[i] ?? '');
      i += 1;
    }
    blocks.push({ kind: 'p', text: parts.join('\n') });
  }
  return blocks;
}

function isBlockStart(line: string): boolean {
  return (
    /^(#{2,3})\s+/.test(line) ||
    MEDIA_LINE.test(line.trim()) ||
    line.startsWith('> ') ||
    /^[-*]\s+/.test(line) ||
    /^\d+\.\s+/.test(line)
  );
}

export function GuideMarkdown({
  text,
  onOpen,
}: {
  text: string;
  onOpen: (chapterId: string) => void;
}) {
  const blocks = parseGuide(text);
  return (
    <div className="guide-md">
      {blocks.map((block, index) => renderBlock(block, index, onOpen))}
    </div>
  );
}

function renderBlock(block: GuideBlock, index: number, onOpen: (chapterId: string) => void): ReactNode {
  const key = `g${index}`;
  switch (block.kind) {
    case 'h':
      return createElement(block.level === 2 ? 'h2' : 'h3', { key }, renderInline(block.text, key, onOpen));
    case 'p':
      return <p key={key}>{renderInline(block.text, key, onOpen)}</p>;
    case 'quote':
      return <blockquote key={key}>{renderInline(block.text, key, onOpen)}</blockquote>;
    case 'ul':
    case 'ol': {
      const Tag = block.kind === 'ol' ? 'ol' : 'ul';
      return (
        <Tag key={key}>
          {block.items.map((item, itemIndex) => (
            <li key={itemIndex}>{renderInline(item, `${key}-${itemIndex}`, onOpen)}</li>
          ))}
        </Tag>
      );
    }
    case 'media':
      return <GuideMedia key={key} alt={block.alt} file={block.file} />;
    default:
      return null;
  }
}

function GuideMedia({ alt, file }: { alt: string; file: string }) {
  const src = mediaUrl(file);
  if (!src) return null;
  if (isVideo(file)) {
    return (
      <figure className="guide-figure">
        <video src={src} controls preload="metadata" />
        {alt ? <figcaption>{alt}</figcaption> : null}
      </figure>
    );
  }
  return (
    <figure className="guide-figure">
      <img src={src} alt={alt} />
      {alt ? <figcaption>{alt}</figcaption> : null}
    </figure>
  );
}

/** 行内：**加粗**、`代码`、[文字](#章节) */
function renderInline(source: string, key: string, onOpen: (chapterId: string) => void): ReactNode[] {
  const out: ReactNode[] = [];
  const pattern = /(\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(#([A-Za-z0-9_-]+)\))/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let n = 0;
  while ((match = pattern.exec(source))) {
    if (match.index > last) out.push(source.slice(last, match.index));
    if (match[2] != null) out.push(<strong key={`${key}-b${n}`}>{match[2]}</strong>);
    else if (match[3] != null) out.push(<code key={`${key}-c${n}`}>{match[3]}</code>);
    else {
      const label = match[4] ?? '';
      const id = match[5] ?? '';
      out.push(
        <button key={`${key}-a${n}`} type="button" className="guide-jump" onClick={() => onOpen(id)}>
          {label}
        </button>,
      );
    }
    last = match.index + match[0].length;
    n += 1;
  }
  if (last < source.length) out.push(source.slice(last));
  return out;
}

import { useMemo, useRef, useState } from 'react';
import { Button, Input } from 'antd';
import { ArrowRightOutlined } from '@ant-design/icons';
import PageHeader from '../components/PageHeader';
import { useAppNav } from '../app-nav';
import {
  GUIDE_CHAPTERS,
  GUIDE_GROUPS,
  chapterById,
  rememberedChapter,
  rememberChapter,
} from '../guide/chapters';
import { GuideMarkdown } from '../guide/markdown';
import { face } from '../theme';

/**
 * 使用教程。顶栏进入，不进左侧浮窗。
 * 左边是章节，右边才滚。每章末尾跳进真正的页面。
 */

const PAGE_STYLE = `
.guide-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
  flex: 1;
  min-height: 0;
  min-width: 0;
  width: 100%;
}
.guide-split {
  display: flex;
  flex: 1;
  min-height: 0;
  min-width: 0;
  align-items: stretch;
  border: 1px solid var(--line-strong);
  border-radius: 12px;
  overflow: hidden;
  background: var(--card);
}
.guide-list {
  width: 240px;
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  overflow: auto;
  border-right: 1px solid var(--line);
  padding: 12px;
  box-sizing: border-box;
}
.guide-group {
  margin: 8px 8px 4px;
  font-size: 12px;
  color: var(--text-3);
}
.guide-chapter {
  display: block;
  width: 100%;
  text-align: left;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 14px;
  line-height: 1.4;
  padding: 8px 10px;
  cursor: pointer;
}
.guide-chapter:hover {
  background: var(--raised);
}
.guide-chapter[aria-current='page'] {
  background: var(--amber-wash);
  box-shadow: inset 3px 0 0 var(--amber);
  font-weight: 500;
}
.guide-detail {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  padding: 28px 32px 96px;
  box-sizing: border-box;
}
.guide-md h2,
.guide-md h3 {
  font-weight: 500;
  color: var(--ink);
  margin: 28px 0 8px;
}
.guide-md h2 { font-size: 18px; }
.guide-md h3 { font-size: 15px; }
.guide-md p,
.guide-md ul,
.guide-md ol,
.guide-md blockquote {
  margin: 0 0 12px;
  font-size: 14px;
  line-height: 1.7;
  color: var(--text);
}
.guide-md ul,
.guide-md ol { padding-left: 1.3em; }
.guide-md li + li { margin-top: 4px; }
.guide-md code {
  font-family: var(--mono);
  font-size: 0.92em;
  background: var(--raised);
  border-radius: 4px;
  padding: 0 4px;
}
.guide-md blockquote {
  margin-left: 0;
  padding: 8px 12px;
  border-left: 3px solid var(--amber);
  background: var(--amber-wash);
  color: var(--text-2);
}
.guide-jump {
  border: none;
  background: none;
  padding: 0;
  color: var(--ink);
  font: inherit;
  font-weight: 500;
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}
.guide-figure {
  margin: 0 0 16px;
}
.guide-figure img,
.guide-figure video {
  display: block;
  width: 100%;
  max-width: 880px;
  border: 1px solid var(--line-strong);
  border-radius: 12px;
  background: var(--paper);
}
.guide-figure figcaption {
  margin-top: 6px;
  font-size: 12px;
  color: var(--text-3);
}
.guide-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 28px;
  padding-top: 16px;
  border-top: 1px solid var(--line);
}
.guide-empty {
  padding: 24px 8px;
  font-size: 13px;
  color: var(--text-3);
}
@media (max-width: 800px) {
  .guide-split { flex-direction: column; }
  .guide-list {
    width: auto;
    max-height: 220px;
    border-right: none;
    border-bottom: 1px solid var(--line);
  }
  .guide-detail { padding: 20px 16px 96px; }
}
`;

export default function GuidePage() {
  const { navigate } = useAppNav();
  const detailRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [currentId, setCurrentId] = useState(rememberedChapter);
  const needle = query.trim().toLowerCase();

  const visible = useMemo(
    () =>
      GUIDE_CHAPTERS.filter((chapter) => {
        if (!needle) return true;
        return `${chapter.group} ${chapter.title} ${chapter.body}`.toLowerCase().includes(needle);
      }),
    [needle],
  );
  const current = visible.find((chapter) => chapter.id === currentId) ?? visible[0];

  const open = (id: string) => {
    const next = chapterById(id);
    if (!next) return;
    setQuery('');
    setCurrentId(next.id);
    rememberChapter(next.id);
    detailRef.current?.scrollTo(0, 0);
  };

  return (
    <div className="app-fill guide-page">
      <style>{PAGE_STYLE}</style>
      <PageHeader title="使用教程" subtitle="按要做的事读。做完可以从这一章跳进对应页面。" />
      <div className="guide-split">
        <aside className="guide-list" aria-label="教程目录">
          <Input
            allowClear
            placeholder="搜索：收货、可用量、生效"
            aria-label="搜索教程"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {visible.length === 0 ? (
            <div className="guide-empty">没有匹配的章节</div>
          ) : (
            GUIDE_GROUPS.map((group) => {
              const items = visible.filter((chapter) => chapter.group === group);
              if (items.length === 0) return null;
              return (
                <div key={group}>
                  <div className="guide-group">{group}</div>
                  {items.map((chapter) => (
                    <button
                      key={chapter.id}
                      type="button"
                      className="guide-chapter"
                      data-testid="guide-chapter"
                      aria-current={chapter.id === current?.id ? 'page' : undefined}
                      onClick={() => open(chapter.id)}
                    >
                      {chapter.title}
                    </button>
                  ))}
                </div>
              );
            })
          )}
        </aside>
        <article
          ref={detailRef}
          className="guide-detail"
          data-testid="guide-detail"
          aria-label={current?.title ?? '没有匹配的章节'}
        >
          {current ? (
            <>
              <h1 style={{ margin: '0 0 16px', fontSize: 22, fontWeight: 500, color: face.ink }}>{current.title}</h1>
              <GuideMarkdown text={current.body} onOpen={open} />
              {current.links.length > 0 ? (
                <div className="guide-actions">
                  {current.links.map((link) => (
                    <Button
                      key={link.page + link.label}
                      type="primary"
                      icon={<ArrowRightOutlined aria-hidden />}
                      data-testid="guide-go"
                      onClick={() => navigate(link.page)}
                    >
                      {link.label}
                    </Button>
                  ))}
                </div>
              ) : null}
            </>
          ) : (
            <div className="guide-empty">没有匹配的章节</div>
          )}
        </article>
      </div>
    </div>
  );
}

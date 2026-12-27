import React, { useMemo, useState } from 'react';
import { BookOpen, NotebookPen, Play, Search, X } from 'lucide-react';
import { formatTimestamp } from '../lib/format';
import { useApp } from '../state/AppContext';

export const SearchPalette: React.FC = () => {
  const { searchOpen, setSearchOpen, courses, videos, notes, navigate } = useApp();
  const [query, setQuery] = useState('');

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const courseMatches = courses
      .filter((c) => !q || c.title.toLowerCase().includes(q) || c.tags.some((t) => t.toLowerCase().includes(q)))
      .slice(0, 5);
    const videoMatches = videos
      .filter(
        (v) =>
          !q ||
          v.title.toLowerCase().includes(q) ||
          v.chapters.some((ch) => ch.title.toLowerCase().includes(q))
      )
      .slice(0, 8);
    const noteMatches = q
      ? notes.filter((n) => n.content.toLowerCase().includes(q)).slice(0, 6)
      : notes.slice(0, 4);
    return { courseMatches, videoMatches, noteMatches };
  }, [query, courses, videos, notes]);

  if (!searchOpen) return null;

  const close = () => {
    setQuery('');
    setSearchOpen(false);
  };

  return (
    <div className="modal-backdrop" onClick={close} style={{ alignItems: 'flex-start', paddingTop: '10vh' }}>
      <div className="modal-panel" style={{ maxWidth: 580 }} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="flex-row" style={{ padding: '14px 18px', borderBottom: '1px solid var(--border-subtle)' }}>
          <Search size={17} style={{ color: 'var(--text-muted)' }} />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search courses, videos, chapters, notes, code snippets..."
            style={{
              flex: 1,
              border: 'none',
              background: 'transparent',
              outline: 'none',
              fontSize: 14.5,
              color: 'var(--text-primary)',
            }}
          />
          <button className="btn-icon" onClick={close} aria-label="Close search">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ maxHeight: '60vh', gap: 14 }}>
          {results.courseMatches.length === 0 &&
            results.videoMatches.length === 0 &&
            results.noteMatches.length === 0 && (
              <p className="field-hint" style={{ textAlign: 'center', padding: '18px 0' }}>
                No matches for "{query}".
              </p>
            )}

          {results.courseMatches.length > 0 && (
            <div className="stack-sm">
              <span className="stat-label">Courses</span>
              {results.courseMatches.map((c) => (
                <button
                  key={c.id}
                  className="search-result-row"
                  onClick={() => {
                    navigate({ name: 'course-detail', courseId: c.id });
                    close();
                  }}
                >
                  <span className="flex-row">
                    <BookOpen size={15} style={{ color: c.accentColor }} />
                    <span style={{ fontWeight: 600 }}>{c.title}</span>
                  </span>
                  <span className="chip">{c.priority}</span>
                </button>
              ))}
            </div>
          )}

          {results.videoMatches.length > 0 && (
            <div className="stack-sm">
              <span className="stat-label">Videos & Chapters</span>
              {results.videoMatches.map((v) => (
                <button
                  key={v.id}
                  className="search-result-row"
                  onClick={() => {
                    navigate({ name: 'watch', videoId: v.id, startAtSec: v.lastPositionSec });
                    close();
                  }}
                >
                  <span className="flex-row" style={{ minWidth: 0 }}>
                    <Play size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                    <span className="truncate">{v.title}</span>
                  </span>
                  <span className="field-hint mono">{formatTimestamp(v.lastPositionSec)}</span>
                </button>
              ))}
            </div>
          )}

          {results.noteMatches.length > 0 && (
            <div className="stack-sm">
              <span className="stat-label">Notes & Bookmarks</span>
              {results.noteMatches.map((n) => (
                <button
                  key={n.id}
                  className="search-result-row"
                  onClick={() => {
                    navigate({ name: 'watch', videoId: n.videoId, startAtSec: n.timestampSec });
                    close();
                  }}
                >
                  <span className="flex-row" style={{ minWidth: 0 }}>
                    <NotebookPen size={14} style={{ color: 'var(--teal)', flexShrink: 0 }} />
                    <span className="truncate">{n.content}</span>
                  </span>
                  <span className="chip chip-accent mono">{formatTimestamp(n.timestampSec)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

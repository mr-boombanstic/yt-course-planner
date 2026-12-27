import React, { useMemo, useState } from 'react';
import { AlertCircle, Bookmark, Brain, NotebookPen, Search, Trash2 } from 'lucide-react';
import { formatTimestamp } from '../lib/format';
import { MarkdownContent } from '../lib/markdown';
import { useApp } from '../state/AppContext';
import { NoteKind } from '../types/models';

interface Props {
  initialKind?: NoteKind | 'all';
}

export const NotesView: React.FC<Props> = ({ initialKind = 'all' }) => {
  const { notes, videos, courses, navigate, deleteNote } = useApp();
  const [filterKind, setFilterKind] = useState<NoteKind | 'all'>(initialKind);
  const [query, setQuery] = useState('');

  const videosById = useMemo(() => new Map(videos.map((v) => [v.id, v])), [videos]);
  const coursesById = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return notes.filter((n) => {
      if (filterKind !== 'all' && n.kind !== filterKind) return false;
      if (!q) return true;
      const v = videosById.get(n.videoId);
      const c = coursesById.get(n.courseId);
      return (
        n.content.toLowerCase().includes(q) ||
        (v?.title.toLowerCase().includes(q) ?? false) ||
        (c?.title.toLowerCase().includes(q) ?? false)
      );
    });
  }, [notes, filterKind, query, videosById, coursesById]);

  const kindTabs: Array<{ id: NoteKind | 'all'; label: string; icon: React.ComponentType<{ size?: number }> }> = [
    { id: 'all', label: 'All', icon: NotebookPen },
    { id: 'note', label: 'Notes', icon: NotebookPen },
    { id: 'bookmark', label: 'Bookmarks', icon: Bookmark },
    { id: 'revisit', label: 'Revisit Flags', icon: AlertCircle },
    { id: 'recall', label: 'Recall Takeaways', icon: Brain },
  ];

  return (
    <div className="page-container">
      <div className="page-header">
        <div className="page-header-text">
          <h1>Notes & Bookmarks</h1>
          <p className="page-subtitle">
            Global searchable archive of your Markdown notes, code snippets, active-recall takeaways, and confusion flags.
          </p>
        </div>
      </div>

      <div className="flex-between flex-wrap" style={{ gap: 12 }}>
        <div className="flex-row flex-wrap">
          {kindTabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className={`chip chip-button ${filterKind === id ? 'active' : ''}`}
              onClick={() => setFilterKind(id)}
            >
              <Icon size={12} /> {label}
            </button>
          ))}
        </div>

        <div className="flex-row" style={{ width: '100%', maxWidth: 340, flex: '1 1 200px' }}>
          <Search size={15} style={{ color: 'var(--text-muted)' }} />
          <input
            className="input"
            placeholder="Search notes, code, videos..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="empty-inline">
          <NotebookPen size={22} />
          <p>
            {notes.length === 0
              ? 'No notes saved yet. Capture timestamped notes, bookmarks, or revisit flags while watching any lesson.'
              : 'No notes match your current filter.'}
          </p>
        </div>
      ) : (
        <div className="stack-md">
          {filtered.map((n) => {
            const video = videosById.get(n.videoId);
            const course = coursesById.get(n.courseId);
            return (
              <div key={n.id} className={`note-card ${n.kind}`}>
                <div className="flex-between flex-wrap">
                  <div className="flex-row flex-wrap">
                    <button
                      className="chip chip-button chip-accent mono"
                      onClick={() =>
                        navigate({ name: 'watch', videoId: n.videoId, startAtSec: n.timestampSec })
                      }
                    >
                      Jump {formatTimestamp(n.timestampSec)}
                    </button>
                    <span className={`chip ${n.kind === 'revisit' ? 'chip-warning' : n.kind === 'recall' ? 'chip-teal' : ''}`}>
                      {n.kind}
                    </span>
                    {course && (
                      <span className="chip">
                        <span className="accent-dot" style={{ background: course.accentColor }} />
                        {course.title}
                      </span>
                    )}
                    {video && <span className="field-hint truncate">{video.title}</span>}
                  </div>
                  <button
                    className="btn-icon"
                    onClick={() => deleteNote(n.id)}
                    aria-label="Delete note"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <MarkdownContent content={n.content} />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

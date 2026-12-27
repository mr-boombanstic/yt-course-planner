import React, { useState } from 'react';
import { AlertCircle, Bookmark, Brain, NotebookPen, Trash2 } from 'lucide-react';
import { formatTimestamp } from '../lib/format';
import { MarkdownContent } from '../lib/markdown';
import { NoteKind, StudyNote } from '../types/models';

interface Props {
  notes: StudyNote[];
  currentTimeSec: number;
  onAdd: (kind: NoteKind, content: string, timestampSec: number) => void;
  onDelete: (noteId: string) => void;
  onSeek: (timestampSec: number) => void;
}

const KIND_META: Record<NoteKind, { label: string; icon: React.ComponentType<{ size?: number }>; chip: string }> = {
  note: { label: 'Note', icon: NotebookPen, chip: 'chip' },
  bookmark: { label: 'Bookmark', icon: Bookmark, chip: 'chip chip-accent' },
  revisit: { label: 'Revisit', icon: AlertCircle, chip: 'chip chip-warning' },
  recall: { label: 'Recall', icon: Brain, chip: 'chip chip-teal' },
};

export const MarkdownNotes: React.FC<Props> = ({ notes, currentTimeSec, onAdd, onDelete, onSeek }) => {
  const [kind, setKind] = useState<NoteKind>('note');
  const [content, setContent] = useState('');
  const [preview, setPreview] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim() && kind !== 'bookmark') return;
    const finalContent =
      content.trim() || `Bookmarked moment at ${formatTimestamp(currentTimeSec)}`;
    onAdd(kind, finalContent, Math.floor(currentTimeSec));
    setContent('');
    setPreview(false);
  };

  return (
    <div className="stack-md">
      <form onSubmit={handleSubmit} className="stack-sm">
        <div className="flex-row flex-wrap">
          {(['note', 'bookmark', 'revisit', 'recall'] as NoteKind[]).map((k) => {
            const meta = KIND_META[k];
            const Icon = meta.icon;
            return (
              <button
                key={k}
                type="button"
                className={`chip chip-button ${kind === k ? 'active' : ''}`}
                onClick={() => setKind(k)}
              >
                <Icon size={12} /> {meta.label}
              </button>
            );
          })}
        </div>

        <div className="flex-between">
          <span className="field-hint mono">At {formatTimestamp(currentTimeSec)} • Markdown supported</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setPreview((p) => !p)}
          >
            {preview ? 'Edit' : 'Preview'}
          </button>
        </div>

        {preview ? (
          <div className="note-card" style={{ minHeight: 82 }}>
            {content.trim() ? (
              <MarkdownContent content={content} />
            ) : (
              <span className="field-hint">Nothing to preview yet...</span>
            )}
          </div>
        ) : (
          <textarea
            className="textarea"
            style={{ minHeight: 78 }}
            placeholder={
              kind === 'revisit'
                ? 'What felt confusing here? Flag it to revisit later...'
                : kind === 'recall'
                  ? 'Summarize this idea in your own words...'
                  : 'Write a note (supports **bold**, `code`, and ```code blocks```)...'
            }
            value={content}
            onChange={(e) => setContent(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                handleSubmit(e);
              }
            }}
          />
        )}

        <button type="submit" className="btn btn-primary btn-sm">
          Save {KIND_META[kind].label} at {formatTimestamp(currentTimeSec)}
        </button>
      </form>

      <div className="divider" />

      {notes.length === 0 ? (
        <p className="field-hint" style={{ textAlign: 'center', padding: '12px 0' }}>
          No notes for this video yet. Capture takeaways, code snippets, or revisit flags as you watch.
        </p>
      ) : (
        <div className="stack-sm">
          {notes.map((n) => {
            const meta = KIND_META[n.kind];
            return (
              <div key={n.id} className={`note-card ${n.kind}`}>
                <div className="flex-between">
                  <div className="flex-row">
                    <button
                      type="button"
                      className="chip chip-button chip-accent mono"
                      onClick={() => onSeek(n.timestampSec)}
                    >
                      {formatTimestamp(n.timestampSec)}
                    </button>
                    <span className={meta.chip}>{meta.label}</span>
                  </div>
                  <button
                    type="button"
                    className="btn-icon"
                    onClick={() => onDelete(n.id)}
                    aria-label="Delete note"
                  >
                    <Trash2 size={13} />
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

import React, { useState } from 'react';
import { Bookmark, Brain, X } from 'lucide-react';
import { formatTimestamp } from '../lib/format';

interface Props {
  open: boolean;
  mode: 'pause-note' | 'active-recall';
  title: string;
  timestampSec?: number;
  initialText?: string;
  onSave: (text: string) => void;
  onSkip: () => void;
}

export const PauseNoteModal: React.FC<Props> = ({
  open,
  mode,
  title,
  timestampSec,
  initialText = '',
  onSave,
  onSkip,
}) => {
  const [text, setText] = useState(initialText);

  if (!open) return null;

  const isRecall = mode === 'active-recall';

  return (
    <div className="modal-backdrop" onClick={onSkip}>
      <div className="modal-panel" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="modal-header">
          <div className="flex-row">
            {isRecall ? (
              <Brain size={19} style={{ color: 'var(--teal)' }} />
            ) : (
              <Bookmark size={19} style={{ color: 'var(--accent)' }} />
            )}
            <h2>{isRecall ? 'Quick Active-Recall Check-In' : 'Save a “Where I Stopped” Note'}</h2>
          </div>
          <button className="btn-icon" onClick={onSkip} aria-label="Close">
            <X size={17} />
          </button>
        </div>

        <div className="modal-body">
          <p className="field-hint">
            {isRecall
              ? `Chunk finished: "${title}". Writing one sentence helps lock it in memory and fights passive watching.`
              : `Saved at ${formatTimestamp(timestampSec ?? 0)} in "${title}". Leave yourself a breadcrumb for next time.`}
          </p>
          <textarea
            className="textarea"
            autoFocus
            placeholder={
              isRecall
                ? 'Write 1 key concept or takeaway you just learned...'
                : 'e.g., Finished explaining useEffect cleanup; try the coding exercise next...'
            }
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                onSave(text.trim());
                setText('');
              }
            }}
          />
          <span className="field-hint">Tip: Press Ctrl/Cmd + Enter to save quickly.</span>
        </div>

        <div className="modal-footer">
          <button className="btn btn-ghost" onClick={onSkip}>
            {isRecall ? 'Skip check-in' : 'Leave without note'}
          </button>
          <button
            className="btn btn-primary"
            onClick={() => {
              onSave(text.trim());
              setText('');
            }}
          >
            {isRecall ? 'Save takeaway' : 'Save pause note'}
          </button>
        </div>
      </div>
    </div>
  );
};

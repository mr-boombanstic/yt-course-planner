import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, Link2, X } from 'lucide-react';
import { buildBackup, encodeCourseShareLink, triggerJsonDownload } from '../lib/sharing';
import { useApp } from '../state/AppContext';

interface Props {
  open: boolean;
  courseId?: string;
  onClose: () => void;
}

export const ShareExportModal: React.FC<Props> = ({ open, courseId, onClose }) => {
  const { courses, modules, videos, notes, sessions, toast } = useApp();
  const [includeProgress, setIncludeProgress] = useState(false);
  const [copied, setCopied] = useState(false);

  const course = useMemo(() => courses.find((c) => c.id === courseId), [courses, courseId]);

  const backup = useMemo(
    () =>
      buildBackup({
        courses,
        modules,
        videos,
        notes,
        sessions,
        includesProgress: includeProgress,
        courseId,
      }),
    [courses, modules, videos, notes, sessions, includeProgress, courseId]
  );

  const shareUrl = useMemo(() => {
    if (!courseId) return '';
    try {
      return encodeCourseShareLink(backup);
    } catch {
      return '';
    }
  }, [backup, courseId]);

  if (!open) return null;

  const isUrlLarge = shareUrl.length > 7500;

  const handleDownload = () => {
    const slug = course
      ? course.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
      : 'full-backup';
    triggerJsonDownload(backup, `studytube-${slug}.json`);
    toast('Downloaded JSON file', 'success');
  };

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      toast('Shareable course link copied!', 'success');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast('Could not copy automatically — select the link manually.', 'error');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="modal-header">
          <div>
            <h2>{course ? `Share "${course.title}"` : 'Export StudyTube Backup'}</h2>
            <p className="field-hint">Zero-server sharing via JSON or encoded URL fragment.</p>
          </div>
          <button className="btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <label className="checklist-item" style={{ background: 'var(--bg-elevated)' }}>
            <input
              type="checkbox"
              checked={includeProgress}
              onChange={(e) => setIncludeProgress(e.target.checked)}
            />
            <div>
              <div style={{ fontWeight: 600, fontSize: 13.5 }}>Include my progress, notes & session history</div>
              <div className="field-hint">Leave unchecked when sharing a clean course template with others.</div>
            </div>
          </label>

          <div className="surface surface-tight stack-sm">
            <div className="flex-row">
              <Download size={16} style={{ color: 'var(--accent)' }} />
              <strong>JSON File Export</strong>
            </div>
            <p className="field-hint">
              Contains {backup.courses.length} course(s), {backup.modules.length} module(s), {backup.videos.length} video(s)
              {includeProgress ? `, ${backup.notes.length} note(s)` : ''}.
            </p>
            <div>
              <button className="btn btn-primary btn-sm" onClick={handleDownload}>
                <Download size={14} /> Download .json
              </button>
            </div>
          </div>

          {courseId && (
            <div className="surface surface-tight stack-sm">
              <div className="flex-row">
                <Link2 size={16} style={{ color: 'var(--teal)' }} />
                <strong>Shareable Link (No Server Needed)</strong>
              </div>
              <p className="field-hint">
                Embeds the course blueprint directly in the URL fragment (personal progress is always stripped for privacy).
              </p>
              <input className="input mono" readOnly value={shareUrl} onFocus={(e) => e.target.select()} />
              {isUrlLarge && (
                <p className="field-hint" style={{ color: 'var(--warning)' }}>
                  This course link is large ({shareUrl.length} chars). For very big courses, sharing the JSON file is more reliable.
                </p>
              )}
              <div>
                <button className="btn btn-secondary btn-sm" onClick={handleCopyLink}>
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  {copied ? 'Copied!' : 'Copy share link'}
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <span className="field-hint">Anyone can import via StudyTube</span>
          <button className="btn btn-ghost" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

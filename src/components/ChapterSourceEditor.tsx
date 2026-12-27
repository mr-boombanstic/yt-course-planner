import React, { useMemo, useRef, useState } from 'react';
import {
  Download,
  FileText,
  ListOrdered,
  Loader2,
  Scissors,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { getChapterSourceBadge } from '../lib/chapters';
import { formatDuration, formatTimestamp } from '../lib/format';
import { segmentTranscriptToTopics } from '../lib/transcript';
import { normalizeUploadedTranscript } from '../lib/transcriptFetcher';
import { buildAutoChunks, parseChaptersFromDescription } from '../lib/youtube';
import { Chapter } from '../types/models';

export type ChapterMode = 'description' | 'transcript' | 'auto';

interface Props {
  durationSec: number;
  autoChunkMinutes: number;
  descriptionText: string;
  onDescriptionTextChange: (val: string) => void;
  transcriptText: string;
  onTranscriptTextChange: (val: string) => void;
  mode: ChapterMode;
  onModeChange: (mode: ChapterMode) => void;
  sensitivity: number;
  onSensitivityChange: (val: number) => void;
  onFetchDescription?: () => void;
  onFetchTranscript?: () => void;
  fetchingSource?: 'description' | 'transcript' | null;
  fetchDisabled?: boolean;
  onTranscriptFileLoaded?: (info: { filename: string; format: string; cueCount: number }) => void;
  onChaptersPreview?: (chapters: Chapter[], inferredDurationSec?: number) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const ChapterSourceEditor: React.FC<Props> = ({
  durationSec,
  autoChunkMinutes,
  descriptionText,
  onDescriptionTextChange,
  transcriptText,
  onTranscriptTextChange,
  mode,
  onModeChange,
  sensitivity,
  onSensitivityChange,
  onFetchDescription,
  onFetchTranscript,
  fetchingSource = null,
  fetchDisabled = false,
  onTranscriptFileLoaded,
}) => {
  const [showAllPreview, setShowAllPreview] = useState(false);
  const [uploadedFile, setUploadedFile] = useState<{
    name: string;
    size: number;
    format: string;
  } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const preview = useMemo(() => {
    if (mode === 'description' && descriptionText.trim()) {
      const chs = parseChaptersFromDescription(descriptionText, durationSec);
      return {
        chapters: chs,
        note:
          chs.length > 0
            ? `${chs.length} creator timestamp chapter(s) detected`
            : 'No timestamps detected in description yet — paste lines like "0:00 Intro" or try Transcript mode.',
      };
    }
    if (mode === 'transcript' && transcriptText.trim()) {
      const res = segmentTranscriptToTopics(transcriptText, {
        totalDurationSec: durationSec,
        sensitivity,
      });
      return {
        chapters: res.chapters,
        note:
          res.cueCount > 0
            ? `Analyzed ${res.cueCount} transcript lines → ${res.chapters.length} topic(s) detected`
            : 'No timestamped lines found in transcript — upload .srt / .vtt / .sbv / .json3 or paste YouTube "Show transcript" text.',
      };
    }
    const auto = buildAutoChunks(durationSec, autoChunkMinutes);
    return {
      chapters: auto,
      note: `Fallback: ${auto.length} equal-time focus chunk(s) (~${autoChunkMinutes}m each). You can split/merge anytime in Watch Studio.`,
    };
  }, [mode, descriptionText, transcriptText, durationSec, autoChunkMinutes, sensitivity]);

  const handleFile = async (file: File) => {
    setUploadError(null);
    if (file.size > 15 * 1024 * 1024) {
      setUploadError('Transcript file is larger than 15 MB. Please upload a smaller caption file.');
      return;
    }
    try {
      const raw = await file.text();
      if (!raw.trim()) {
        setUploadError('The selected file is empty.');
        return;
      }
      const normalized = normalizeUploadedTranscript(raw, file.name);
      onTranscriptTextChange(normalized.text);
      onModeChange('transcript');
      setUploadedFile({
        name: file.name,
        size: file.size,
        format: normalized.detectedFormat.toUpperCase(),
      });
      const res = segmentTranscriptToTopics(normalized.text, {
        totalDurationSec: durationSec,
        sensitivity,
      });
      onTranscriptFileLoaded?.({
        filename: file.name,
        format: normalized.detectedFormat.toUpperCase(),
        cueCount: res.cueCount,
      });
    } catch {
      setUploadError('Could not read the selected transcript file.');
    }
  };

  const visiblePreview = showAllPreview ? preview.chapters : preview.chapters.slice(0, 6);

  return (
    <div className="stack-sm">
      <div className="tab-bar tab-bar-fit" role="tablist" aria-label="Chapter detection mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'description'}
          className={`tab-btn ${mode === 'description' ? 'active' : ''}`}
          onClick={() => onModeChange('description')}
        >
          <ListOrdered size={13} /> Description
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'transcript'}
          className={`tab-btn ${mode === 'transcript' ? 'active' : ''}`}
          onClick={() => onModeChange('transcript')}
        >
          <FileText size={13} /> Transcript
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'auto'}
          className={`tab-btn ${mode === 'auto' ? 'active' : ''}`}
          onClick={() => onModeChange('auto')}
        >
          <Scissors size={13} /> Auto
        </button>
      </div>

      {mode === 'description' && (
        <div className="field">
          <div className="flex-between flex-wrap" style={{ gap: 6 }}>
            <label className="field-label" htmlFor="ch-desc-input">
              YouTube description or timestamps (most accurate)
            </label>
            {onFetchDescription && (
              <button
                id="fetch-description-btn"
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onFetchDescription}
                disabled={fetchDisabled || fetchingSource !== null}
              >
                {fetchingSource === 'description' ? (
                  <Loader2 size={13} className="spin" />
                ) : (
                  <Download size={13} />
                )}
                {fetchingSource === 'description' ? 'Fetching...' : 'Fetch description'}
              </button>
            )}
          </div>
          <textarea
            id="ch-desc-input"
            className="textarea mono"
            style={{ minHeight: 96 }}
            placeholder={'00:00 Intro & Setup\n08:40 JavaScript Functions\n26:15 Array Methods (map/filter)'}
            value={descriptionText}
            onChange={(e) => onDescriptionTextChange(e.target.value)}
          />
          <span className="field-hint">
            Paste the full description or click <strong>Fetch description</strong> (uses <code>yt-dlp</code> / native HTTP on Desktop &amp; Android, or YouTube API / local helper on Web).
          </span>
        </div>
      )}

      {mode === 'transcript' && (
        <div className="stack-sm">
          <div className="field">
            <div className="flex-between flex-wrap" style={{ gap: 6 }}>
              <label className="field-label" htmlFor="ch-transcript-input">
                Paste or upload transcript (offline, zero AI)
              </label>
              <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                <button
                  id="upload-transcript-btn"
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={13} /> Upload file
                </button>
                {onFetchTranscript && (
                  <button
                    id="fetch-transcript-btn"
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={onFetchTranscript}
                    disabled={fetchDisabled || fetchingSource !== null}
                  >
                    {fetchingSource === 'transcript' ? (
                      <Loader2 size={13} className="spin" />
                    ) : (
                      <Download size={13} />
                    )}
                    {fetchingSource === 'transcript' ? 'Fetching...' : 'Fetch transcript'}
                  </button>
                )}
                <input
                  ref={fileInputRef}
                  id="transcript-file-input"
                  type="file"
                  accept=".txt,.srt,.vtt,.sbv,.json,.json3,.xml,text/plain,text/vtt,application/json,application/xml,text/xml"
                  className="sr-only"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (file) await handleFile(file);
                    e.target.value = '';
                  }}
                />
              </div>
            </div>

            {uploadedFile && (
              <div
                className="flex-between"
                style={{
                  padding: '6px 10px',
                  borderRadius: 8,
                  background: 'var(--teal-soft)',
                  border: '1px solid rgba(45, 212, 191, 0.3)',
                  fontSize: 12.5,
                }}
              >
                <span className="truncate" style={{ minWidth: 0 }}>
                  <strong>{uploadedFile.name}</strong> · {uploadedFile.format} · {formatBytes(uploadedFile.size)}
                </span>
                <button
                  type="button"
                  className="btn-icon"
                  style={{ minWidth: 26, minHeight: 26, padding: 3 }}
                  aria-label="Clear uploaded transcript"
                  onClick={() => {
                    setUploadedFile(null);
                    onTranscriptTextChange('');
                  }}
                >
                  <X size={13} />
                </button>
              </div>
            )}

            {uploadError && (
              <span className="field-hint" style={{ color: 'var(--danger)' }}>
                {uploadError}
              </span>
            )}

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={async (e) => {
                e.preventDefault();
                setDragOver(false);
                const file = e.dataTransfer.files?.[0];
                if (file) await handleFile(file);
              }}
              style={{
                borderRadius: 10,
                outline: dragOver ? '2px dashed var(--teal)' : 'none',
                outlineOffset: 2,
              }}
            >
              <textarea
                id="ch-transcript-input"
                className="textarea mono"
                style={{ minHeight: 112 }}
                placeholder={'Drop a .srt / .vtt / .sbv / .json3 / .xml / .txt file here, upload one above, or paste:\n0:00\nWelcome! Today we learn JavaScript functions...'}
                value={transcriptText}
                onChange={(e) => {
                  onTranscriptTextChange(e.target.value);
                  if (uploadedFile && !e.target.value.trim()) setUploadedFile(null);
                }}
              />
            </div>
            <span className="field-hint">
              Supports YouTube “Show transcript” copy-paste, <code>.txt</code>, <code>.srt</code>, <code>.vtt</code>, <code>.sbv</code>, <code>.json3</code>, and <code>.xml</code> files.
            </span>
          </div>

          <div className="field">
            <div className="flex-between">
              <label className="field-label" htmlFor="ch-sensitivity">
                Topic sensitivity: {sensitivity < 0.35 ? 'Fewer, broader topics' : sensitivity > 0.65 ? 'More, finer topics' : 'Balanced'}
              </label>
              <span className="field-hint mono">{Math.round(sensitivity * 100)}%</span>
            </div>
            <input
              id="ch-sensitivity"
              type="range"
              min={0.1}
              max={0.9}
              step={0.05}
              value={sensitivity}
              onChange={(e) => onSensitivityChange(Number(e.target.value))}
              className="range-input"
            />
            <span className="field-hint">
              Uses lexical vocabulary shifts (TextTiling), transition cues, and pause gaps to avoid cutting mid-explanation.
            </span>
          </div>
        </div>
      )}

      {mode === 'auto' && (
        <div className="pause-note-callout" style={{ borderLeftColor: 'var(--accent)' }}>
          Equal-time chunks (~{autoChunkMinutes} min) are used only as a fallback when neither description timestamps nor a transcript are available. Inside Watch Studio you can always <strong>split here</strong>, <strong>merge with next</strong>, or click <strong>Finish this topic</strong>.
        </div>
      )}

      {/* Live Preview */}
      <div className="surface surface-tight stack-sm" style={{ background: 'var(--bg-input)', padding: '12px 13px' }}>
        <div className="flex-between flex-wrap">
          <span className="flex-row" style={{ fontSize: 12.5, fontWeight: 600 }}>
            <Sparkles size={13} style={{ color: 'var(--teal)' }} />
            {preview.note}
          </span>
          {preview.chapters.length > 6 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: '2px 7px', fontSize: 11.5 }}
              onClick={() => setShowAllPreview((v) => !v)}
            >
              {showAllPreview ? 'Show less' : `Show all ${preview.chapters.length}`}
            </button>
          )}
        </div>

        <div className="stack-sm" style={{ gap: 5 }}>
          {visiblePreview.map((ch) => {
            const badge = getChapterSourceBadge(ch);
            return (
              <div key={ch.id} className="chapter-mini-row" style={{ background: 'var(--bg-surface)', borderRadius: 7 }}>
                <div className="flex-row" style={{ minWidth: 0, flex: 1 }}>
                  <span className="mono field-hint" style={{ flexShrink: 0 }}>
                    {formatTimestamp(ch.startSec)}
                  </span>
                  <span className="truncate" style={{ fontWeight: 500, fontSize: 12.8 }}>
                    {ch.title}
                  </span>
                </div>
                <div className="flex-row" style={{ flexShrink: 0 }}>
                  <span className="field-hint tabular" style={{ fontSize: 11.5 }}>
                    {formatDuration(Math.max(0, ch.endSec - ch.startSec))}
                  </span>
                  <span className={badge.className} style={{ fontSize: 10.5, padding: '1.5px 6px' }}>
                    {badge.label}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

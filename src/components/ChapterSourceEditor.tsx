import React, { useMemo, useState } from 'react';
import { FileText, ListOrdered, Scissors, Sparkles } from 'lucide-react';
import { getChapterSourceBadge } from '../lib/chapters';
import { formatDuration, formatTimestamp } from '../lib/format';
import { segmentTranscriptToTopics } from '../lib/transcript';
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
  onChaptersPreview?: (chapters: Chapter[], inferredDurationSec?: number) => void;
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
}) => {
  const [showAllPreview, setShowAllPreview] = useState(false);

  const preview = useMemo(() => {
    if (mode === 'description' && descriptionText.trim()) {
      const chs = parseChaptersFromDescription(descriptionText, durationSec);
      return { chapters: chs, note: `${chs.length} creator timestamp chapter(s) detected` };
    }
    if (mode === 'transcript' && transcriptText.trim()) {
      const res = segmentTranscriptToTopics(transcriptText, {
        totalDurationSec: durationSec,
        sensitivity,
      });
      return {
        chapters: res.chapters,
        note: `Analyzed ${res.cueCount} transcript lines → ${res.chapters.length} topic(s) detected`,
      };
    }
    const auto = buildAutoChunks(durationSec, autoChunkMinutes);
    return {
      chapters: auto,
      note: `Fallback: ${auto.length} equal-time focus chunk(s) (~${autoChunkMinutes}m each). You can split/merge anytime in Watch Studio.`,
    };
  }, [mode, descriptionText, transcriptText, durationSec, autoChunkMinutes, sensitivity]);

  const visiblePreview = showAllPreview ? preview.chapters : preview.chapters.slice(0, 6);

  return (
    <div className="stack-sm">
      <div className="tab-bar" role="tablist" aria-label="Chapter detection mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'description'}
          className={`tab-btn ${mode === 'description' ? 'active' : ''}`}
          onClick={() => onModeChange('description')}
        >
          <ListOrdered size={13} /> Description Chapters
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'transcript'}
          className={`tab-btn ${mode === 'transcript' ? 'active' : ''}`}
          onClick={() => onModeChange('transcript')}
        >
          <FileText size={13} /> Transcript Analysis (No AI)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'auto'}
          className={`tab-btn ${mode === 'auto' ? 'active' : ''}`}
          onClick={() => onModeChange('auto')}
        >
          <Scissors size={13} /> Auto-Chunks
        </button>
      </div>

      {mode === 'description' && (
        <div className="field">
          <label className="field-label" htmlFor="ch-desc-input">
            Paste creator timestamps from YouTube description (most accurate)
          </label>
          <textarea
            id="ch-desc-input"
            className="textarea mono"
            style={{ minHeight: 96 }}
            placeholder={'00:00 Intro & Setup\n08:40 JavaScript Functions\n26:15 Array Methods (map/filter)'}
            value={descriptionText}
            onChange={(e) => onDescriptionTextChange(e.target.value)}
          />
          <span className="field-hint">
            Supports <code>0:00 Title</code>, <code>[12:30] - Title</code>, <code>1:05:20 Title</code>, and trailing timestamps.
          </span>
        </div>
      )}

      {mode === 'transcript' && (
        <div className="stack-sm">
          <div className="field">
            <label className="field-label" htmlFor="ch-transcript-input">
              Paste YouTube “Show transcript” text, SRT, or VTT (pure code — offline, zero AI)
            </label>
            <textarea
              id="ch-transcript-input"
              className="textarea mono"
              style={{ minHeight: 112 }}
              placeholder={'0:00\nWelcome! Today we learn JavaScript functions...\n0:32\nParameters let you pass values into a function...\n18:05\nNow let\'s move on to array methods like map and filter...'}
              value={transcriptText}
              onChange={(e) => onTranscriptTextChange(e.target.value)}
            />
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

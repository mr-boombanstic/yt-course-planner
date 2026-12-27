import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  Clock,
  Edit3,
  ExternalLink,
  Link2,
  ListChecks,
  Merge,
  NotebookPen,
  Pause,
  RotateCcw,
  Save,
  Scissors,
  SkipForward,
  Zap,
} from 'lucide-react';
import { MarkdownNotes } from '../components/MarkdownNotes';
import { PauseNoteModal } from '../components/PauseNoteModal';
import { PomodoroBar } from '../components/PomodoroBar';
import { YouTubePlayer, YouTubePlayerHandle } from '../components/YouTubePlayer';
import {
  getChapterSourceBadge,
  mergeChapterWithNext,
  splitChapterAt,
  updateChapterBoundary,
} from '../lib/chapters';
import {
  effectiveSeconds,
  formatDuration,
  formatRelativeDays,
  formatTimestamp,
  parseTimestampToSec,
} from '../lib/format';
import { buildAutoChunks, getExternalYouTubeUrl } from '../lib/youtube';
import { useApp } from '../state/AppContext';
import { Chapter, NoteKind, PlannedSegment } from '../types/models';

interface Props {
  videoId: string;
  startAtSec?: number;
  queue?: PlannedSegment[];
  queueIndex?: number;
}

const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];

export const WatchView: React.FC<Props> = ({ videoId, startAtSec, queue, queueIndex = 0 }) => {
  const {
    courses,
    videos,
    notes,
    settings,
    navigate,
    saveVideoProgress,
    updateVideo,
    toggleChapterComplete,
    addNote,
    deleteNote,
    logStudySession,
    toast,
  } = useApp();

  const video = videos.find((v) => v.id === videoId);
  const course = courses.find((c) => c.id === video?.courseId);
  const videoNotes = useMemo(() => notes.filter((n) => n.videoId === videoId), [notes, videoId]);

  const playerRef = useRef<YouTubePlayerHandle>(null);
  const sessionStartRef = useRef<number>(Date.now());
  const sessionStartPosRef = useRef<number>(startAtSec ?? video?.lastPositionSec ?? 0);
  const sessionLoggedRef = useRef(false);
  const lastSavedSecRef = useRef<number>(startAtSec ?? video?.lastPositionSec ?? 0);
  const chaptersCompletedCountRef = useRef(0);
  const softPromptShownForTargetRef = useRef<number | null>(null);

  const initialPos = startAtSec ?? video?.lastPositionSec ?? 0;
  const [currentSec, setCurrentSec] = useState(initialPos);
  const [playbackRate, setPlaybackRate] = useState(
    video?.playbackRateOverride ?? course?.defaultPlaybackRate ?? settings.defaultPlaybackRate ?? 1.25
  );
  const [sideTab, setSideTab] = useState<'chunks' | 'notes' | 'resources'>('chunks');
  const [showRecap, setShowRecap] = useState(Boolean(video && (video.lastPositionSec > 20 || video.lastPauseNote)));
  const [manualTimeInput, setManualTimeInput] = useState(formatTimestamp(initialPos));
  const [recallModal, setRecallModal] = useState<Chapter | null>(null);
  const [pauseModalOpen, setPauseModalOpen] = useState(false);

  // Soft-stop UX safety net state (never abruptly cuts off mid-explanation)
  const activeQueueSeg = queue && queue[queueIndex] ? queue[queueIndex] : undefined;
  const nextQueueSeg = queue && queue[queueIndex + 1] ? queue[queueIndex + 1] : undefined;
  const [softTargetEndSec, setSoftTargetEndSec] = useState<number | null>(activeQueueSeg?.endSec ?? null);
  const [softStopBanner, setSoftStopBanner] = useState<{ reason: 'queue' | 'pomodoro' } | null>(null);

  // Inline chapter editing state
  const [editingChapterId, setEditingChapterId] = useState<string | null>(null);
  const [editChTitle, setEditChTitle] = useState('');
  const [editChStart, setEditChStart] = useState('');
  const [editChEnd, setEditChEnd] = useState('');

  // Reset session refs when switching video
  useEffect(() => {
    const start = startAtSec ?? video?.lastPositionSec ?? 0;
    setCurrentSec(start);
    setManualTimeInput(formatTimestamp(start));
    sessionStartRef.current = Date.now();
    sessionStartPosRef.current = start;
    lastSavedSecRef.current = start;
    sessionLoggedRef.current = false;
    chaptersCompletedCountRef.current = 0;
    softPromptShownForTargetRef.current = null;
    setSoftTargetEndSec(activeQueueSeg?.endSec ?? null);
    setSoftStopBanner(null);
    setEditingChapterId(null);
    setShowRecap(Boolean(video && (video.lastPositionSec > 20 || video.lastPauseNote)));
  }, [videoId, startAtSec]); // eslint-disable-line react-hooks/exhaustive-deps

  const flushSessionLog = useCallback(
    async (note?: string) => {
      if (!video || sessionLoggedRef.current) return;
      const elapsedSec = Math.round((Date.now() - sessionStartRef.current) / 1000);
      if (elapsedSec < 20 && chaptersCompletedCountRef.current === 0) return;
      sessionLoggedRef.current = true;
      const contentSec = Math.max(
        elapsedSec * playbackRate,
        Math.max(0, lastSavedSecRef.current - sessionStartPosRef.current)
      );
      await logStudySession({
        courseId: video.courseId,
        videoId: video.id,
        startedAt: new Date(sessionStartRef.current).toISOString(),
        endedAt: new Date().toISOString(),
        durationSec: Math.max(20, elapsedSec),
        contentSecCovered: Math.round(contentSec),
        playbackRate,
        chaptersCompleted: chaptersCompletedCountRef.current,
        note,
      });
    },
    [video, playbackRate, logStudySession]
  );

  useEffect(() => {
    return () => {
      if (video && lastSavedSecRef.current > 0) {
        saveVideoProgress(video.id, lastSavedSecRef.current, { celebrate: false });
      }
      flushSessionLog();
    };
  }, [video?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!video || !course) {
    return (
      <div className="page-container">
        <div className="empty-inline">
          <p>Video not found.</p>
          <button className="btn btn-secondary btn-sm" onClick={() => navigate({ name: 'home' })}>
            Back Home
          </button>
        </div>
      </div>
    );
  }

  const remainingRawSec = Math.max(0, video.durationSec - currentSec);
  const remainingEffectiveSec = effectiveSeconds(remainingRawSec, playbackRate);
  const timeSavedSec = Math.max(0, remainingRawSec - remainingEffectiveSec);

  const sortedChapters = [...video.chapters].sort((a, b) => a.startSec - b.startSec);
  const activeChapter =
    sortedChapters.find((ch) => currentSec >= ch.startSec && currentSec < ch.endSec) ??
    sortedChapters.find((ch) => !ch.completed);

  const handleTimeUpdate = (sec: number, dur?: number) => {
    setCurrentSec(sec);
    if (dur && dur > 60 && Math.abs(dur - video.durationSec) > 30 && video.chapters.every((c) => c.isAutoChunk)) {
      const nextDur = Math.floor(dur);
      const allIncomplete = video.chapters.every((c) => !c.completed);
      updateVideo(video.id, {
        durationSec: nextDur,
        ...(allIncomplete ? { chapters: buildAutoChunks(nextDur, settings.autoChunkMinutes) } : {}),
      });
    }
    if (Math.abs(sec - lastSavedSecRef.current) >= 8) {
      lastSavedSecRef.current = sec;
      saveVideoProgress(video.id, sec, { celebrate: false });
    }
    // Soft stop (does NOT abruptly pause you mid-explanation)
    if (
      softTargetEndSec !== null &&
      softPromptShownForTargetRef.current !== softTargetEndSec &&
      sec >= softTargetEndSec - 2 &&
      softTargetEndSec < video.durationSec - 10
    ) {
      softPromptShownForTargetRef.current = softTargetEndSec;
      setSoftStopBanner({ reason: 'queue' });
      toast('Target time reached — extend anytime or pause when ready.', 'info');
    }
  };

  const handleSeek = (sec: number) => {
    const clamped = Math.max(0, Math.min(video.durationSec, sec));
    setCurrentSec(clamped);
    setManualTimeInput(formatTimestamp(clamped));
    lastSavedSecRef.current = clamped;
    playerRef.current?.seekTo(clamped);
    saveVideoProgress(video.id, clamped, { celebrate: false });
  };

  const handleExtendSoftStop = (extraSec: number, label: string) => {
    const nextEnd = Math.min(video.durationSec, Math.max(currentSec, softTargetEndSec ?? currentSec) + extraSec);
    setSoftTargetEndSec(nextEnd);
    setSoftStopBanner(null);
    playerRef.current?.play();
    toast(`Extended by ${label} (until ${formatTimestamp(nextEnd)})`, 'success');
  };

  const handleFinishCurrentTopic = () => {
    if (!activeChapter) {
      handleExtendSoftStop(300, '+5m');
      return;
    }
    const targetEnd = Math.min(video.durationSec, activeChapter.endSec);
    setSoftTargetEndSec(targetEnd);
    setSoftStopBanner(null);
    playerRef.current?.play();
    toast(`Extended through "${activeChapter.title}" (${formatTimestamp(targetEnd)})`, 'success');
  };

  const handleSpeedChange = async (rate: number) => {
    setPlaybackRate(rate);
    playerRef.current?.setPlaybackRate(rate);
    await updateVideo(video.id, { playbackRateOverride: rate });
  };

  const handleToggleChapter = async (ch: Chapter) => {
    const nextDone = !ch.completed;
    if (nextDone) {
      chaptersCompletedCountRef.current++;
      await toggleChapterComplete(video.id, ch.id, true);
      if (settings.promptActiveRecallOnChunk) {
        setRecallModal(ch);
      }
    } else {
      await toggleChapterComplete(video.id, ch.id, false);
    }
  };

  const handleSplitHere = async () => {
    const updated = splitChapterAt(video.chapters, currentSec, video.durationSec);
    if (updated.length === video.chapters.length) {
      toast('Move playhead at least 10s away from a chapter boundary to split.', 'info');
      return;
    }
    await updateVideo(video.id, { chapters: updated });
    toast(`Split topic at ${formatTimestamp(currentSec)}`, 'success');
  };

  const handleMergeWithNext = async (chapterId: string) => {
    const updated = mergeChapterWithNext(video.chapters, chapterId);
    if (updated.length === video.chapters.length) return;
    await updateVideo(video.id, { chapters: updated });
    toast('Merged with next chapter', 'success');
  };

  const startEditChapter = (ch: Chapter) => {
    setEditingChapterId(ch.id);
    setEditChTitle(ch.title);
    setEditChStart(formatTimestamp(ch.startSec));
    setEditChEnd(formatTimestamp(ch.endSec));
  };

  const saveEditChapter = async (chapterId: string) => {
    const startSec = parseTimestampToSec(editChStart);
    const endSec = parseTimestampToSec(editChEnd);
    const updated = updateChapterBoundary(
      video.chapters,
      chapterId,
      {
        title: editChTitle,
        startSec: startSec ?? undefined,
        endSec: endSec ?? undefined,
      },
      video.durationSec
    );
    await updateVideo(video.id, { chapters: updated });
    setEditingChapterId(null);
    toast('Chapter updated', 'success');
  };

  const handleSaveRecall = async (text: string) => {
    if (!recallModal) return;
    if (text) {
      await toggleChapterComplete(video.id, recallModal.id, true, text);
      await addNote({
        courseId: video.courseId,
        videoId: video.id,
        chapterId: recallModal.id,
        timestampSec: Math.floor(currentSec),
        kind: 'recall',
        content: `**${recallModal.title}**: ${text}`,
      });
      toast('Active-recall takeaway saved!', 'success');
    }
    setRecallModal(null);
  };

  const handleAddNote = async (kind: NoteKind, content: string, timestampSec: number) => {
    await addNote({
      courseId: video.courseId,
      videoId: video.id,
      chapterId: activeChapter?.id,
      timestampSec,
      kind,
      content,
    });
    toast(`Saved ${kind} at ${formatTimestamp(timestampSec)}`, 'success');
  };

  const handleManualCheckpointSave = async () => {
    const parsed = parseTimestampToSec(manualTimeInput);
    const sec = parsed !== null ? parsed : currentSec;
    handleSeek(sec);
    toast(`Saved checkpoint at ${formatTimestamp(sec)}`, 'success');
  };

  const handleWrapUp = () => {
    playerRef.current?.pause();
    if (settings.promptPauseNoteOnExit) {
      setPauseModalOpen(true);
    } else {
      flushSessionLog();
      navigate({ name: 'course-detail', courseId: course.id });
    }
  };

  const handleSavePauseAndLeave = async (text: string) => {
    await saveVideoProgress(video.id, currentSec, {
      pauseNote: text || video.lastPauseNote,
      celebrate: false,
    });
    await flushSessionLog(text || undefined);
    setPauseModalOpen(false);
    toast('Progress & pause note saved!', 'success');
    navigate({ name: 'course-detail', courseId: course.id });
  };

  const goNextInQueue = () => {
    if (!nextQueueSeg || !queue) return;
    saveVideoProgress(video.id, currentSec, { celebrate: false });
    navigate({
      name: 'watch',
      videoId: nextQueueSeg.videoId,
      startAtSec: nextQueueSeg.startSec,
      queue,
      queueIndex: queueIndex + 1,
    });
  };

  const recentBookmark = videoNotes.find((n) => n.kind === 'bookmark');
  const canSplitHere = sortedChapters.some((c) => currentSec > c.startSec + 10 && currentSec < c.endSec - 10);

  return (
    <div className="stack-md">
      {/* Compact Top Bar */}
      <div className="flex-between flex-wrap">
        <div className="flex-row flex-wrap" style={{ minWidth: 0 }}>
          <button className="btn btn-ghost btn-sm" onClick={handleWrapUp}>
            <ArrowLeft size={15} /> Back to {course.title}
          </button>
          <span className="chip">{formatRelativeDays(video.lastWatchedAt)}</span>
        </div>
        <div className="flex-row flex-wrap">
          <a
            className="btn btn-ghost btn-sm"
            href={getExternalYouTubeUrl(video.youtubeId, currentSec)}
            target="_blank"
            rel="noopener noreferrer"
          >
            <ExternalLink size={14} /> Open on YouTube
          </a>
          <button className="btn btn-secondary btn-sm" onClick={handleWrapUp}>
            <Save size={14} /> Save & Wrap Up
          </button>
        </div>
      </div>

      {/* Guided Session Queue Banner */}
      {activeQueueSeg && queue && (
        <div className="queue-banner">
          <div className="stack-sm" style={{ gap: 2 }}>
            <strong style={{ fontSize: 13.5 }}>
              Guided Queue • Segment {queueIndex + 1} of {queue.length}: {activeQueueSeg.chapterTitle}
            </strong>
            <span className="field-hint mono">
              Window: {formatTimestamp(activeQueueSeg.startSec)} → {formatTimestamp(softTargetEndSec ?? activeQueueSeg.endSec)} ({formatDuration(activeQueueSeg.effectiveDurationSec)} at {activeQueueSeg.playbackRate}×)
            </span>
          </div>
          <div className="flex-row flex-wrap">
            {nextQueueSeg ? (
              <button className="btn btn-primary btn-sm" onClick={goNextInQueue}>
                Next segment <SkipForward size={14} />
              </button>
            ) : (
              <span className="chip chip-success">Final segment in queue</span>
            )}
          </div>
        </div>
      )}

      {/* Welcome Back Recap Banner */}
      {showRecap && (
        <div className="recap-banner">
          <div className="stack-sm" style={{ gap: 4, minWidth: 0, flex: 1 }}>
            <div className="flex-row flex-wrap">
              <strong style={{ fontSize: 13.5, color: 'var(--text-primary)' }}>
                Welcome back • Stopped at {formatTimestamp(video.lastPositionSec)}
              </strong>
              {activeChapter && <span className="chip chip-teal">{activeChapter.title}</span>}
              {video.lastWatchedAt && <span className="chip">{formatRelativeDays(video.lastWatchedAt)}</span>}
            </div>
            {video.lastPauseNote && (
              <span style={{ fontSize: 13, color: 'var(--text-primary)' }}>
                Your note: “{video.lastPauseNote}”
              </span>
            )}
            {!video.lastPauseNote && recentBookmark && (
              <span style={{ fontSize: 12.8, color: 'var(--text-secondary)' }}>
                Bookmark at {formatTimestamp(recentBookmark.timestampSec)}: {recentBookmark.content}
              </span>
            )}
          </div>
          <div className="flex-row flex-wrap">
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => handleSeek(Math.max(0, currentSec - 30))}
            >
              <RotateCcw size={13} /> -30s
            </button>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => handleSeek(Math.max(0, currentSec - 120))}
            >
              <RotateCcw size={13} /> -2m
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => setShowRecap(false)}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="watch-layout">
        {/* Left Studio Area */}
        <div className="watch-main">
          <YouTubePlayer
            ref={playerRef}
            youtubeId={video.youtubeId}
            startSec={initialPos}
            playbackRate={playbackRate}
            onTimeUpdate={handleTimeUpdate}
            onStateChange={(state) => {
              if (state === 'ended') {
                saveVideoProgress(video.id, video.durationSec, { completed: true });
                flushSessionLog();
              } else if (state === 'paused') {
                saveVideoProgress(video.id, currentSec, { celebrate: false });
              }
            }}
          />

          {/* Soft-Stop Safety Net Banner */}
          {softStopBanner && (
            <div className="recap-banner" style={{ background: 'var(--warning-soft)', borderColor: 'rgba(245, 158, 11, 0.35)' }}>
              <div className="stack-sm" style={{ gap: 2, minWidth: 0, flex: 1 }}>
                <strong style={{ fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Clock size={15} style={{ color: 'var(--warning)' }} />
                  {softStopBanner.reason === 'pomodoro'
                    ? 'Focus sprint ended — still mid-concept?'
                    : `Target window reached (${formatTimestamp(softTargetEndSec ?? currentSec)}) — still mid-topic?`}
                </strong>
                <span className="field-hint">
                  No hard cut-off. Extend to finish understanding this explanation, or pause right here.
                </span>
              </div>
              <div className="flex-row flex-wrap">
                <button className="btn btn-secondary btn-sm" onClick={() => handleExtendSoftStop(180, '+3m')}>
                  +3 min
                </button>
                <button className="btn btn-secondary btn-sm" onClick={() => handleExtendSoftStop(300, '+5m')}>
                  +5 min
                </button>
                {activeChapter && activeChapter.endSec > currentSec + 15 && (
                  <button className="btn btn-primary btn-sm" onClick={handleFinishCurrentTopic}>
                    Finish topic ({formatTimestamp(activeChapter.endSec)})
                  </button>
                )}
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    playerRef.current?.pause();
                    setSoftStopBanner(null);
                    setPauseModalOpen(true);
                  }}
                >
                  <Pause size={13} /> Pause & note
                </button>
                {nextQueueSeg && softStopBanner.reason === 'queue' && (
                  <button className="btn btn-ghost btn-sm" onClick={goNextInQueue}>
                    Next →
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Speed, ETA, Rewind & Checkpoint Controls */}
          <div className="player-controls-bar">
            <div className="speed-pills">
              {SPEEDS.map((s) => (
                <button
                  key={s}
                  className={`speed-pill ${playbackRate === s ? 'active' : ''}`}
                  onClick={() => handleSpeedChange(s)}
                >
                  {s}×
                </button>
              ))}
            </div>

            <div className="flex-row flex-wrap" style={{ fontSize: 12.5 }}>
              <span className="chip tabular">ETA: {formatDuration(remainingEffectiveSec)} left</span>
              {timeSavedSec >= 30 && (
                <span className="chip chip-teal tabular">
                  <Zap size={11} /> Save {formatDuration(timeSavedSec)}
                </span>
              )}
              <button className="btn btn-ghost btn-sm" onClick={() => handleSeek(Math.max(0, currentSec - 30))}>
                <RotateCcw size={13} /> 30s
              </button>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  addNote({
                    courseId: video.courseId,
                    videoId: video.id,
                    chapterId: activeChapter?.id,
                    timestampSec: Math.floor(currentSec),
                    kind: 'bookmark',
                    content: `Quick bookmark${activeChapter ? ` in ${activeChapter.title}` : ''}`,
                  });
                  toast(`Bookmarked ${formatTimestamp(currentSec)}`, 'success');
                }}
              >
                <Bookmark size={13} /> Bookmark
              </button>
            </div>
          </div>

          <PomodoroBar
            workMinutes={settings.pomodoroWorkMinutes}
            breakMinutes={settings.pomodoroBreakMinutes}
            onFocusComplete={() => {
              // Soft stop: don't cut off playback abruptly if mid-topic
              setSoftStopBanner({ reason: 'pomodoro' });
              toast('Focus sprint complete! Finish your topic or take a quick break.', 'info');
            }}
          />

          {/* Title + Manual Checkpoint Sync */}
          <div className="surface surface-tight flex-between flex-wrap">
            <div className="stack-sm" style={{ gap: 3, minWidth: 0, flex: 1 }}>
              <h1 style={{ fontSize: '1.25rem' }}>{video.title}</h1>
              <span className="field-hint mono">
                Position: {formatTimestamp(currentSec)} / {formatTimestamp(video.durationSec)}
                {activeChapter ? ` • ${activeChapter.title}` : ''}
              </span>
            </div>
            <div className="flex-row">
              <input
                className="input mono"
                style={{ width: 92, padding: '6px 9px', fontSize: 12.5 }}
                value={manualTimeInput}
                onChange={(e) => setManualTimeInput(e.target.value)}
                title="Manually jump or save timestamp (mm:ss)"
              />
              <button className="btn btn-secondary btn-sm" onClick={handleManualCheckpointSave}>
                Set time
              </button>
            </div>
          </div>
        </div>

        {/* Right Side Panel: Chunks / Notes / Resources */}
        <aside className="watch-side">
          <div className="side-panel">
            <div className="tab-bar">
              <button
                className={`tab-btn ${sideTab === 'chunks' ? 'active' : ''}`}
                onClick={() => setSideTab('chunks')}
              >
                <ListChecks size={14} /> Chunks ({video.chapters.filter((c) => c.completed).length}/{video.chapters.length})
              </button>
              <button
                className={`tab-btn ${sideTab === 'notes' ? 'active' : ''}`}
                onClick={() => setSideTab('notes')}
              >
                <NotebookPen size={14} /> Notes ({videoNotes.length})
              </button>
              <button
                className={`tab-btn ${sideTab === 'resources' ? 'active' : ''}`}
                onClick={() => setSideTab('resources')}
              >
                <Link2 size={14} /> Links ({video.resources.length})
              </button>
            </div>

            <div className="side-panel-scroll">
              {sideTab === 'chunks' && (
                <div className="stack-sm">
                  {/* Manual Split Safety Net Toolbar */}
                  <div className="flex-between flex-wrap" style={{ paddingBottom: 2 }}>
                    <span className="field-hint">Wrong boundary? Edit, merge, or split.</span>
                    <button
                      id="split-chunk-here-btn"
                      className="btn btn-secondary btn-sm"
                      disabled={!canSplitHere}
                      onClick={handleSplitHere}
                      title="Split the current topic chunk right at the current video timestamp"
                    >
                      <Scissors size={12} /> Split at {formatTimestamp(currentSec)}
                    </button>
                  </div>

                  {sortedChapters.map((ch, idx) => {
                    const isActive = activeChapter?.id === ch.id;
                    const dur = Math.max(0, ch.endSec - ch.startSec);
                    const badge = getChapterSourceBadge(ch);
                    const isEditing = editingChapterId === ch.id;

                    return (
                      <div
                        key={ch.id}
                        className={`chapter-item ${isActive ? 'active' : ''} ${ch.completed ? 'done' : ''}`}
                      >
                        {isEditing ? (
                          <div className="stack-sm">
                            <input
                              className="input"
                              style={{ padding: '6px 9px', fontSize: 13 }}
                              value={editChTitle}
                              onChange={(e) => setEditChTitle(e.target.value)}
                              placeholder="Topic title"
                            />
                            <div className="flex-row">
                              <input
                                className="input mono"
                                style={{ padding: '5px 8px', fontSize: 12 }}
                                value={editChStart}
                                onChange={(e) => setEditChStart(e.target.value)}
                                title="Start time (mm:ss)"
                              />
                              <span className="field-hint">→</span>
                              <input
                                className="input mono"
                                style={{ padding: '5px 8px', fontSize: 12 }}
                                value={editChEnd}
                                onChange={(e) => setEditChEnd(e.target.value)}
                                title="End time (mm:ss)"
                              />
                            </div>
                            <div className="flex-row" style={{ justifyContent: 'flex-end' }}>
                              <button className="btn btn-ghost btn-sm" onClick={() => setEditingChapterId(null)}>
                                Cancel
                              </button>
                              <button className="btn btn-primary btn-sm" onClick={() => saveEditChapter(ch.id)}>
                                Save
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="chapter-item-row">
                              <button
                                className={`chapter-check ${ch.completed ? 'checked' : ''}`}
                                onClick={() => handleToggleChapter(ch)}
                                aria-label={`Complete ${ch.title}`}
                              >
                                {ch.completed && <Check size={12} />}
                              </button>
                              <button
                                className="btn-ghost"
                                style={{ border: 'none', padding: 0, textAlign: 'left', flex: 1, minWidth: 0 }}
                                onClick={() => handleSeek(ch.startSec)}
                              >
                                <div style={{ fontWeight: 600, fontSize: 13.2, color: 'var(--text-primary)' }}>
                                  {ch.title}
                                </div>
                                <div className="flex-row flex-wrap" style={{ gap: 5, marginTop: 2 }}>
                                  <span className="field-hint mono">
                                    {formatTimestamp(ch.startSec)} – {formatTimestamp(ch.endSec)} ({formatDuration(effectiveSeconds(dur, playbackRate))})
                                  </span>
                                  <span className={badge.className} style={{ fontSize: 9.5, padding: '1px 5px' }}>
                                    {badge.label}
                                  </span>
                                </div>
                              </button>
                            </div>
                            <div className="flex-row" style={{ justifyContent: 'flex-end', gap: 4 }}>
                              <button
                                className="btn btn-ghost btn-sm"
                                style={{ padding: '2px 7px', fontSize: 11.5 }}
                                onClick={() => startEditChapter(ch)}
                                title="Edit chapter title or time boundary"
                              >
                                <Edit3 size={11} /> Edit
                              </button>
                              {idx < sortedChapters.length - 1 && (
                                <button
                                  className="btn btn-ghost btn-sm"
                                  style={{ padding: '2px 7px', fontSize: 11.5 }}
                                  onClick={() => handleMergeWithNext(ch.id)}
                                  title="Merge this chunk with the next one"
                                >
                                  <Merge size={11} /> Merge next
                                </button>
                              )}
                            </div>
                            {ch.recallAnswer && (
                              <div className="pause-note-callout" style={{ fontSize: 12 }}>
                                {ch.recallAnswer}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })}

                  <div className="divider" />
                  <button
                    className={`btn btn-sm ${video.completed ? 'btn-secondary' : 'btn-primary'}`}
                    onClick={() =>
                      saveVideoProgress(video.id, video.completed ? currentSec : video.durationSec, {
                        completed: !video.completed,
                      })
                    }
                  >
                    <Check size={14} />
                    {video.completed ? 'Mark video incomplete' : 'Mark full video complete'}
                  </button>
                  {nextQueueSeg && (
                    <button className="btn btn-secondary btn-sm" onClick={goNextInQueue}>
                      Continue to next queue segment <ArrowRight size={14} />
                    </button>
                  )}
                </div>
              )}

              {sideTab === 'notes' && (
                <MarkdownNotes
                  notes={videoNotes}
                  currentTimeSec={currentSec}
                  onAdd={handleAddNote}
                  onDelete={deleteNote}
                  onSeek={handleSeek}
                />
              )}

              {sideTab === 'resources' && (
                <div className="stack-sm">
                  {video.resources.length === 0 ? (
                    <p className="field-hint" style={{ textAlign: 'center', padding: '16px 0' }}>
                      No attached docs, GitHub repos, or slides yet. Edit this video from the course page to add links.
                    </p>
                  ) : (
                    video.resources.map((r) => (
                      <a
                        key={r.id}
                        href={r.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="note-card"
                        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
                      >
                        <span className="truncate" style={{ fontWeight: 600, fontSize: 13.5 }}>
                          {r.label}
                        </span>
                        <ExternalLink size={14} style={{ flexShrink: 0 }} />
                      </a>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* Active-Recall Check-In */}
      <PauseNoteModal
        open={Boolean(recallModal)}
        mode="active-recall"
        title={recallModal?.title ?? ''}
        onSave={handleSaveRecall}
        onSkip={() => setRecallModal(null)}
      />

      {/* Where I Stopped Pause Note */}
      <PauseNoteModal
        open={pauseModalOpen}
        mode="pause-note"
        title={video.title}
        timestampSec={currentSec}
        initialText={video.lastPauseNote ?? ''}
        onSave={handleSavePauseAndLeave}
        onSkip={() => {
          setPauseModalOpen(false);
          flushSessionLog();
          navigate({ name: 'course-detail', courseId: course.id });
        }}
      />
    </div>
  );
};

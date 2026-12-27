import React, { useMemo, useState } from 'react';
import { Clock, Play, Sparkles, Zap } from 'lucide-react';
import { EmptyOnboarding } from '../components/EmptyOnboarding';
import { formatDuration, formatTimestamp } from '../lib/format';
import { buildSessionPlan } from '../lib/planner';
import { useApp } from '../state/AppContext';
import { PlannerPreset } from '../types/models';

interface Props {
  preselectedCourseId?: string;
  preselectedVideoIds?: string[];
  initialBudgetMinutes?: number;
}

const PRESETS: Array<{ id: PlannerPreset; title: string; desc: string }> = [
  {
    id: 'complete-chapters',
    title: 'Complete Chapters (Best Fit)',
    desc: 'Packs whole unwatched chapters without cutting mid-concept.',
  },
  {
    id: 'priority-deadline',
    title: 'Priority / Deadline First',
    desc: 'Focuses on high-priority lessons and closest deadlines.',
  },
  {
    id: 'balanced-mix',
    title: 'Balanced Mix',
    desc: 'Spreads your time evenly across every selected video.',
  },
];

const SPEEDS = [1, 1.25, 1.5, 1.75, 2];

export const PlannerView: React.FC<Props> = ({
  preselectedCourseId,
  preselectedVideoIds,
  initialBudgetMinutes,
}) => {
  const { courses, videos, settings, navigate } = useApp();

  const unwatchedVideos = useMemo(() => videos.filter((v) => !v.completed), [videos]);

  const [budgetMinutes, setBudgetMinutes] = useState(initialBudgetMinutes ?? 60);
  const [preset, setPreset] = useState<PlannerPreset>('complete-chapters');
  const [playbackRate, setPlaybackRate] = useState(settings.defaultPlaybackRate || 1.25);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => {
    if (preselectedVideoIds?.length) return new Set(preselectedVideoIds);
    if (preselectedCourseId) {
      return new Set(unwatchedVideos.filter((v) => v.courseId === preselectedCourseId).map((v) => v.id));
    }
    return new Set(unwatchedVideos.slice(0, 6).map((v) => v.id));
  });

  const coursesById = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);

  const targetVideos = useMemo(
    () => unwatchedVideos.filter((v) => selectedIds.has(v.id)),
    [unwatchedVideos, selectedIds]
  );

  const plan = useMemo(
    () =>
      buildSessionPlan({
        budgetMinutes,
        preset,
        playbackRate,
        videos: targetVideos,
        courses,
      }),
    [budgetMinutes, preset, playbackRate, targetVideos, courses]
  );

  if (courses.length === 0) {
    return (
      <div className="page-container">
        <EmptyOnboarding />
      </div>
    );
  }

  const toggleVideo = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const launchQueue = () => {
    if (plan.segments.length === 0) return;
    const first = plan.segments[0];
    navigate({
      name: 'watch',
      videoId: first.videoId,
      startAtSec: first.startSec,
      queue: plan.segments,
      queueIndex: 0,
    });
  };

  const timeSavedSec = Math.max(0, plan.totalRawSec - plan.totalEffectiveSec);

  return (
    <div className="page-container">
      <div className="page-header">
        <div className="page-header-text">
          <h1>Smart Time-Budget Planner</h1>
          <p className="page-subtitle">
            Only have 1 hour for 3 videos? Pick your time window and get the exact portions to watch right now.
          </p>
        </div>
      </div>

      <div className="planner-layout">
        {/* Controls Column */}
        <div className="surface stack-lg">
          <div className="field">
            <div className="flex-between">
              <label className="field-label" htmlFor="planner-budget-range">
                Available study time
              </label>
              <span className="chip chip-accent mono" style={{ fontSize: 13 }}>
                {budgetMinutes} min
              </span>
            </div>
            <input
              id="planner-budget-range"
              type="range"
              min={10}
              max={180}
              step={5}
              value={budgetMinutes}
              onChange={(e) => setBudgetMinutes(Number(e.target.value))}
              className="range-input"
            />
            <div className="flex-row flex-wrap">
              {[15, 30, 45, 60, 90, 120].map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`chip chip-button tabular ${budgetMinutes === m ? 'active' : ''}`}
                  onClick={() => setBudgetMinutes(m)}
                >
                  {m}m
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span className="field-label">Playback speed</span>
            <div className="speed-pills">
              {SPEEDS.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`speed-pill ${playbackRate === s ? 'active' : ''}`}
                  onClick={() => setPlaybackRate(s)}
                >
                  {s}×
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span className="field-label">Planning strategy</span>
            <div className="stack-sm">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`preset-card ${preset === p.id ? 'active' : ''}`}
                  onClick={() => setPreset(p.id)}
                >
                  <strong>{p.title}</strong>
                  <span>{p.desc}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <div className="flex-between">
              <span className="field-label">Videos to include ({targetVideos.length})</span>
              <div className="flex-row">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setSelectedIds(new Set(unwatchedVideos.map((v) => v.id)))}
                >
                  All
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setSelectedIds(new Set())}
                >
                  None
                </button>
              </div>
            </div>
            {unwatchedVideos.length === 0 ? (
              <p className="field-hint">Every video is completed! Add more videos inside a course.</p>
            ) : (
              <div className="checklist-box">
                {unwatchedVideos.map((v) => {
                  const course = coursesById.get(v.courseId);
                  const checked = selectedIds.has(v.id);
                  return (
                    <label key={v.id} className={`checklist-item ${checked ? 'checked' : ''}`}>
                      <input type="checkbox" checked={checked} onChange={() => toggleVideo(v.id)} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="truncate" style={{ fontSize: 13, fontWeight: 600 }}>
                          {v.title}
                        </div>
                        <div className="field-hint truncate">
                          {course?.title} • {formatDuration(Math.max(0, v.durationSec - v.lastPositionSec))} left
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Recommended Plan Output */}
        <div className="surface stack-lg">
          <div className="flex-between flex-wrap">
            <div className="stack-sm" style={{ gap: 4 }}>
              <h2 className="section-title">
                <Sparkles size={17} style={{ color: 'var(--teal)' }} /> Recommended Session Queue
              </h2>
              <span className="field-hint tabular">
                {plan.segments.length} segment(s) • {formatDuration(plan.totalEffectiveSec)} real watch time (of {budgetMinutes}m budget)
              </span>
            </div>
            <button
              id="launch-session-queue-btn"
              className="btn btn-primary"
              disabled={plan.segments.length === 0}
              onClick={launchQueue}
            >
              <Play size={15} /> Start Guided Session
            </button>
          </div>

          <div className="grid-3">
            <div className="stat-tile" style={{ background: 'var(--bg-elevated)' }}>
              <span className="stat-label">Content Covered</span>
              <span className="stat-value">{formatDuration(plan.totalRawSec)}</span>
              <span className="stat-sub">Original runtime</span>
            </div>
            <div className="stat-tile" style={{ background: 'var(--bg-elevated)' }}>
              <span className="stat-label">Actual Time</span>
              <span className="stat-value">{formatDuration(plan.totalEffectiveSec)}</span>
              <span className="stat-sub">At {playbackRate}× speed</span>
            </div>
            <div className="stat-tile" style={{ background: 'var(--bg-elevated)' }}>
              <span className="stat-label">Time Saved</span>
              <span className="stat-value flex-row" style={{ gap: 5, color: 'var(--teal)' }}>
                <Zap size={18} />
                {formatDuration(timeSavedSec)}
              </span>
              <span className="stat-sub">{formatDuration(plan.remainingBudgetSec)} buffer</span>
            </div>
          </div>

          {plan.segments.length === 0 ? (
            <div className="empty-inline">
              <Clock size={22} />
              <p>Select at least one unwatched video on the left to generate a session plan.</p>
            </div>
          ) : (
            <div className="stack-sm">
              {plan.segments.map((seg, idx) => (
                <div key={seg.id} className="segment-row">
                  <div className="segment-index">{idx + 1}</div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 14 }} className="truncate">
                      {seg.chapterTitle}
                    </div>
                    <div className="field-hint truncate">
                      {seg.videoTitle} • {seg.courseTitle}
                    </div>
                    <div className="flex-row flex-wrap" style={{ marginTop: 6 }}>
                      <span className="chip chip-accent mono">
                        {formatTimestamp(seg.startSec)} → {formatTimestamp(seg.endSec)}
                      </span>
                      <span className="chip tabular">{formatDuration(seg.effectiveDurationSec)} watch</span>
                      <span className="chip chip-teal">{seg.reason}</span>
                    </div>
                  </div>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      navigate({
                        name: 'watch',
                        videoId: seg.videoId,
                        startAtSec: seg.startSec,
                        queue: plan.segments,
                        queueIndex: idx,
                      })
                    }
                  >
                    <Play size={13} /> Jump
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

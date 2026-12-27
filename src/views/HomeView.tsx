import React, { useMemo } from 'react';
import {
  ArrowRight,
  Bookmark,
  Clock,
  Flame,
  Play,
  Plus,
  RotateCcw,
  Target,
} from 'lucide-react';
import { EmptyOnboarding } from '../components/EmptyOnboarding';
import { formatDuration, formatRelativeDays, formatTimestamp } from '../lib/format';
import { computeCourseStats } from '../lib/planner';
import { computeStreakSummary } from '../lib/streaks';
import { getYouTubeThumbnail } from '../lib/youtube';
import { useApp } from '../state/AppContext';

export const HomeView: React.FC = () => {
  const { courses, videos, notes, sessions, settings, navigate, setCourseWizardOpen } = useApp();

  const streaks = useMemo(
    () => computeStreakSummary(sessions, videos, notes, settings.dailyGoalMinutes),
    [sessions, videos, notes, settings.dailyGoalMinutes]
  );

  const continueVideos = useMemo(() => {
    const active = videos
      .filter((v) => !v.completed && (v.lastWatchedAt || v.lastPositionSec > 0))
      .sort((a, b) => (b.lastWatchedAt ?? '').localeCompare(a.lastWatchedAt ?? ''));
    if (active.length > 0) return active.slice(0, 4);
    return videos.filter((v) => !v.completed).slice(0, 3);
  }, [videos]);

  const revisitNotes = useMemo(
    () => notes.filter((n) => n.kind === 'revisit').slice(0, 4),
    [notes]
  );

  const coursesById = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);

  const totalRemainingEffectiveSec = useMemo(() => {
    let sum = 0;
    for (const c of courses) {
      const cVids = videos.filter((v) => v.courseId === c.id);
      sum += computeCourseStats(c, cVids, settings.defaultPlaybackRate).remainingEffectiveSec;
    }
    return sum;
  }, [courses, videos, settings.defaultPlaybackRate]);

  if (courses.length === 0) {
    return (
      <div className="page-container">
        <EmptyOnboarding />
      </div>
    );
  }

  return (
    <div className="page-container">
      <div className="page-header">
        <div className="page-header-text">
          <h1>Pick up where you left off</h1>
          <p className="page-subtitle">
            Your saved timestamps, pause notes, and bite-sized plan for today.
          </p>
        </div>
        <div className="header-actions">
          <button
            id="home-plan-btn"
            className="btn btn-secondary"
            onClick={() => navigate({ name: 'planner' })}
          >
            <Clock size={15} /> Plan a 60m session
          </button>
          <button
            id="home-new-course-btn"
            className="btn btn-primary"
            onClick={() => setCourseWizardOpen(true)}
          >
            <Plus size={15} /> New course
          </button>
        </div>
      </div>

      {/* Compact Metrics Strip */}
      <div className="grid-4">
        <div className="stat-tile">
          <span className="stat-label">Today</span>
          <span className="stat-value">{streaks.todayMinutes}m</span>
          <span className="stat-sub">Goal: {settings.dailyGoalMinutes}m</span>
        </div>
        <div className="stat-tile">
          <span className="stat-label">Streak</span>
          <span className="stat-value flex-row" style={{ gap: 6 }}>
            <Flame size={20} style={{ color: streaks.currentStreak > 0 ? 'var(--warning)' : 'var(--text-muted)' }} />
            {streaks.currentStreak}d
          </span>
          <span className="stat-sub">Best: {streaks.longestStreak} days</span>
        </div>
        <div className="stat-tile">
          <span className="stat-label">Remaining</span>
          <span className="stat-value">{formatDuration(totalRemainingEffectiveSec)}</span>
          <span className="stat-sub">At {settings.defaultPlaybackRate}× speed</span>
        </div>
        <div className="stat-tile">
          <span className="stat-label">Time Saved</span>
          <span className="stat-value">{formatDuration(streaks.totalTimeSavedMinutes * 60)}</span>
          <span className="stat-sub">Via faster playback</span>
        </div>
      </div>

      {/* Continue Watching Hub */}
      <section className="section-block">
        <div className="section-header">
          <h2 className="section-title">
            <Play size={16} style={{ color: 'var(--accent)' }} /> Continue Studying
          </h2>
          <button className="btn btn-ghost btn-sm" onClick={() => navigate({ name: 'courses' })}>
            All courses <ArrowRight size={14} />
          </button>
        </div>

        {continueVideos.length === 0 ? (
          <div className="empty-inline">
            <p>All videos are completed! Add a new lesson or create your next course.</p>
            <button className="btn btn-primary btn-sm" onClick={() => setCourseWizardOpen(true)}>
              Create course
            </button>
          </div>
        ) : (
          <div className="stack-md">
            {continueVideos.map((v) => {
              const course = coursesById.get(v.courseId);
              const pct = v.durationSec > 0 ? Math.min(100, Math.round((v.lastPositionSec / v.durationSec) * 100)) : 0;
              const activeCh =
                v.chapters.find((ch) => v.lastPositionSec >= ch.startSec && v.lastPositionSec < ch.endSec) ??
                v.chapters.find((ch) => !ch.completed);
              const recentBookmark = notes.find((n) => n.videoId === v.id && n.kind === 'bookmark');
              return (
                <div key={v.id} className="continue-card">
                  <div className="thumb-wrap">
                    <img
                      src={v.thumbnailUrl || getYouTubeThumbnail(v.youtubeId)}
                      alt={v.title}
                      loading="lazy"
                    />
                    <span className="thumb-overlay-time">{formatTimestamp(v.lastPositionSec)}</span>
                    <div className="thumb-progress-bar">
                      <div style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                  <div className="continue-body">
                    <div className="stack-sm" style={{ gap: 5 }}>
                      <div className="flex-row flex-wrap">
                        {course && (
                          <button
                            className="chip chip-button"
                            onClick={() => navigate({ name: 'course-detail', courseId: course.id })}
                          >
                            <span className="accent-dot" style={{ background: course.accentColor }} />
                            {course.title}
                          </button>
                        )}
                        <span className="chip">{formatRelativeDays(v.lastWatchedAt)}</span>
                        {activeCh && <span className="chip chip-teal">{activeCh.title}</span>}
                      </div>
                      <h3 style={{ fontSize: '1.03rem' }}>{v.title}</h3>
                      {v.lastPauseNote && (
                        <div className="pause-note-callout">
                          <span style={{ color: 'var(--teal)', fontWeight: 600 }}>Last note: </span>
                          {v.lastPauseNote}
                        </div>
                      )}
                      {!v.lastPauseNote && recentBookmark && (
                        <div className="flex-row field-hint">
                          <Bookmark size={12} style={{ color: 'var(--accent)' }} />
                          <span className="truncate">
                            Bookmark at {formatTimestamp(recentBookmark.timestampSec)}: {recentBookmark.content}
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="flex-row flex-wrap">
                      <button
                        className="btn btn-primary btn-sm"
                        onClick={() =>
                          navigate({ name: 'watch', videoId: v.id, startAtSec: v.lastPositionSec })
                        }
                      >
                        <Play size={13} />
                        {v.lastPositionSec > 5 ? `Resume ${formatTimestamp(v.lastPositionSec)}` : 'Start lesson'}
                      </button>
                      {v.lastPositionSec > 35 && (
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() =>
                            navigate({
                              name: 'watch',
                              videoId: v.id,
                              startAtSec: Math.max(0, v.lastPositionSec - 30),
                            })
                          }
                        >
                          <RotateCcw size={13} /> Rewind 30s
                        </button>
                      )}
                      <span className="field-hint tabular">
                        {formatDuration(Math.max(0, v.durationSec - v.lastPositionSec))} left ({pct}%)
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Quick Time-Budget Launcher + Revisit Queue */}
      <div className="grid-2">
        <div className="surface stack-md">
          <div className="section-title">
            <Target size={16} style={{ color: 'var(--accent)' }} /> Quick Session Launcher
          </div>
          <p className="field-hint">
            Tell StudyTube how much time you have and it will pick the cleanest unwatched portions across your courses.
          </p>
          <div className="flex-row flex-wrap">
            {[20, 30, 45, 60, 90].map((min) => (
              <button
                key={min}
                className="btn btn-secondary btn-sm tabular"
                onClick={() => navigate({ name: 'planner', initialBudgetMinutes: min })}
              >
                {min} min
              </button>
            ))}
          </div>
        </div>

        <div className="surface stack-md">
          <div className="flex-between">
            <div className="section-title">
              <Bookmark size={16} style={{ color: 'var(--warning)' }} /> Flagged to Revisit
            </div>
            <button className="btn btn-ghost btn-sm" onClick={() => navigate({ name: 'notes', filterKind: 'revisit' })}>
              View all
            </button>
          </div>
          {revisitNotes.length === 0 ? (
            <p className="field-hint">No confusion flags right now. Flag any tricky timestamp while watching to revisit it later.</p>
          ) : (
            <div className="stack-sm">
              {revisitNotes.map((n) => (
                <button
                  key={n.id}
                  className="search-result-row"
                  style={{ background: 'var(--bg-elevated)' }}
                  onClick={() => navigate({ name: 'watch', videoId: n.videoId, startAtSec: n.timestampSec })}
                >
                  <span className="truncate" style={{ fontSize: 13 }}>{n.content}</span>
                  <span className="chip chip-warning mono">{formatTimestamp(n.timestampSec)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

import React, { useMemo } from 'react';
import { Award, Clock, Flame, History, Zap } from 'lucide-react';
import { formatDuration, formatRelativeDays } from '../lib/format';
import { computeCourseStats } from '../lib/planner';
import { computeStreakSummary } from '../lib/streaks';
import { useApp } from '../state/AppContext';

export const AnalyticsView: React.FC = () => {
  const { courses, videos, notes, sessions, settings, navigate } = useApp();

  const summary = useMemo(
    () => computeStreakSummary(sessions, videos, notes, settings.dailyGoalMinutes),
    [sessions, videos, notes, settings.dailyGoalMinutes]
  );

  const maxMinutes = useMemo(
    () => Math.max(settings.dailyGoalMinutes, ...summary.last14Days.map((d) => d.minutes), 15),
    [summary.last14Days, settings.dailyGoalMinutes]
  );

  const videosById = useMemo(() => new Map(videos.map((v) => [v.id, v])), [videos]);
  const coursesById = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);

  return (
    <div className="page-container">
      <div className="page-header">
        <div className="page-header-text">
          <h1>Study Analytics & Milestones</h1>
          <p className="page-subtitle">
            Track consistency, time saved through faster playback, and your course progress over time.
          </p>
        </div>
      </div>

      <div className="grid-4">
        <div className="stat-tile">
          <span className="stat-label">Current Streak</span>
          <span className="stat-value flex-row" style={{ gap: 6 }}>
            <Flame size={20} style={{ color: 'var(--warning)' }} />
            {summary.currentStreak}d
          </span>
          <span className="stat-sub">Longest: {summary.longestStreak} days</span>
        </div>
        <div className="stat-tile">
          <span className="stat-label">Last 7 Days</span>
          <span className="stat-value">{formatDuration(summary.last7DaysTotalMinutes * 60)}</span>
          <span className="stat-sub">Today: {summary.todayMinutes}m</span>
        </div>
        <div className="stat-tile">
          <span className="stat-label">Total Focused</span>
          <span className="stat-value">{formatDuration(summary.totalMinutes * 60)}</span>
          <span className="stat-sub">{sessions.length} session(s)</span>
        </div>
        <div className="stat-tile">
          <span className="stat-label">Time Saved</span>
          <span className="stat-value flex-row" style={{ gap: 6, color: 'var(--teal)' }}>
            <Zap size={18} />
            {formatDuration(summary.totalTimeSavedMinutes * 60)}
          </span>
          <span className="stat-sub">Vs. 1× watch time</span>
        </div>
      </div>

      {/* 14-day study bar chart */}
      <section className="surface stack-sm">
        <div className="flex-between flex-wrap">
          <h2 className="section-title">
            <Clock size={16} style={{ color: 'var(--accent)' }} /> Last 14 Days Study Time
          </h2>
          <span className="field-hint tabular">Daily goal: {settings.dailyGoalMinutes}m</span>
        </div>
        <div className="bar-chart" role="img" aria-label="14-day study minutes bar chart">
          {summary.last14Days.map((day) => {
            const pct = Math.min(100, Math.round((day.minutes / maxMinutes) * 100));
            return (
              <div key={day.dateKey} className="bar-col" title={`${day.dateKey}: ${day.minutes}m (${day.sessions} sessions)`}>
                <span className="field-hint tabular" style={{ fontSize: 10 }}>
                  {day.minutes > 0 ? `${day.minutes}` : ''}
                </span>
                <div className="bar-fill-track">
                  <div className="bar-fill" style={{ height: `${pct}%` }} />
                </div>
                <span className="bar-label">{day.label.slice(0, 2)}</span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Course breakdown + Milestones */}
      <div className="grid-2">
        <section className="surface stack-md">
          <h2 className="section-title">Course Completion</h2>
          {courses.length === 0 ? (
            <p className="field-hint">No courses created yet.</p>
          ) : (
            courses.map((course) => {
              const cVids = videos.filter((v) => v.courseId === course.id);
              const stats = computeCourseStats(course, cVids, settings.defaultPlaybackRate);
              return (
                <div key={course.id} className="stack-sm" style={{ gap: 5 }}>
                  <div className="flex-between">
                    <button
                      className="btn-ghost"
                      style={{ border: 'none', padding: 0, fontWeight: 600, fontSize: 13.5 }}
                      onClick={() => navigate({ name: 'course-detail', courseId: course.id })}
                    >
                      {course.title}
                    </button>
                    <span className="field-hint tabular">
                      {stats.percentComplete}% • {formatDuration(stats.remainingEffectiveSec)} left
                    </span>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{ width: `${stats.percentComplete}%`, background: course.accentColor }}
                    />
                  </div>
                </div>
              );
            })
          )}
        </section>

        <section className="surface stack-md">
          <h2 className="section-title">
            <Award size={16} style={{ color: 'var(--teal)' }} /> Milestones
          </h2>
          <div className="stack-sm">
            {summary.milestones.map((m) => (
              <div key={m.id} className={`milestone-card ${m.achieved ? 'achieved' : ''}`}>
                <div className="milestone-icon">
                  <Award size={18} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 13.5 }}>{m.title}</div>
                  <div className="field-hint">{m.description}</div>
                </div>
                <span className={`chip tabular ${m.achieved ? 'chip-success' : ''}`}>
                  {m.achieved ? 'Done' : m.progressText}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Recent Session Log */}
      <section className="surface stack-md">
        <h2 className="section-title">
          <History size={16} style={{ color: 'var(--accent)' }} /> Recent Study History
        </h2>
        {sessions.length === 0 ? (
          <p className="field-hint">
            Completed watch sessions automatically appear here with focus time, playback speed, and notes.
          </p>
        ) : (
          <div className="stack-sm">
            {sessions.slice(0, 12).map((s) => {
              const v = videosById.get(s.videoId);
              const c = coursesById.get(s.courseId);
              return (
                <div key={s.id} className="note-card" style={{ gap: 4 }}>
                  <div className="flex-between flex-wrap">
                    <div className="flex-row flex-wrap">
                      <strong style={{ fontSize: 13.5 }}>{v?.title ?? 'Lesson'}</strong>
                      {c && <span className="chip">{c.title}</span>}
                    </div>
                    <span className="field-hint tabular">
                      {formatDuration(s.durationSec)} at {s.playbackRate}× • {formatRelativeDays(s.startedAt)}
                    </span>
                  </div>
                  {s.note && <p className="field-hint">“{s.note}”</p>}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

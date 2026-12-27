import React, { useMemo, useRef, useState } from 'react';
import { Calendar, Clock, GripVertical, Plus, Upload } from 'lucide-react';
import { EmptyOnboarding } from '../components/EmptyOnboarding';
import { formatDuration } from '../lib/format';
import { computeCourseStats } from '../lib/planner';
import { validateBackup } from '../lib/sharing';
import { useApp } from '../state/AppContext';

export const CoursesView: React.FC = () => {
  const {
    courses,
    videos,
    settings,
    navigate,
    reorderCourses,
    setCourseWizardOpen,
    importBackup,
    toast,
  } = useApp();

  const [dragId, setDragId] = useState<string | null>(null);
  const [filterPriority, setFilterPriority] = useState<'all' | 'high' | 'medium' | 'low'>('all');
  const fileRef = useRef<HTMLInputElement>(null);

  const visibleCourses = useMemo(
    () => (filterPriority === 'all' ? courses : courses.filter((c) => c.priority === filterPriority)),
    [courses, filterPriority]
  );

  const handleDrop = async (targetId: string) => {
    if (!dragId || dragId === targetId) return;
    const ids = courses.map((c) => c.id);
    const from = ids.indexOf(dragId);
    const to = ids.indexOf(targetId);
    if (from === -1 || to === -1) return;
    ids.splice(from, 1);
    ids.splice(to, 0, dragId);
    setDragId(null);
    await reorderCourses(ids);
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const backup = validateBackup(JSON.parse(await file.text()));
      await importBackup(backup, 'merge');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Invalid JSON file', 'error');
    } finally {
      e.target.value = '';
    }
  };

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
          <h1>Your Courses</h1>
          <p className="page-subtitle">Drag cards to reorder priority. Click any course to manage modules, videos, and chapters.</p>
        </div>
        <div className="header-actions">
          <button className="btn btn-secondary" onClick={() => fileRef.current?.click()}>
            <Upload size={15} /> Import JSON
          </button>
          <input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" onChange={handleImport} />
          <button className="btn btn-primary" onClick={() => setCourseWizardOpen(true)}>
            <Plus size={15} /> New course
          </button>
        </div>
      </div>

      <div className="flex-row flex-wrap">
        {(['all', 'high', 'medium', 'low'] as const).map((p) => (
          <button
            key={p}
            className={`chip chip-button ${filterPriority === p ? 'active' : ''}`}
            onClick={() => setFilterPriority(p)}
          >
            {p === 'all' ? 'All priorities' : `${p[0].toUpperCase()}${p.slice(1)} priority`}
          </button>
        ))}
      </div>

      <div className="grid-2">
        {visibleCourses.map((course) => {
          const courseVideos = videos.filter((v) => v.courseId === course.id);
          const stats = computeCourseStats(course, courseVideos, course.defaultPlaybackRate || settings.defaultPlaybackRate);
          return (
            <article
              key={course.id}
              draggable={filterPriority === 'all'}
              onDragStart={() => setDragId(course.id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => handleDrop(course.id)}
              onDragEnd={() => setDragId(null)}
              className={`course-card ${dragId === course.id ? 'dragging' : ''}`}
              onClick={() => navigate({ name: 'course-detail', courseId: course.id })}
              style={{ cursor: 'pointer' }}
            >
              <div className="course-card-top">
                <div className="stack-sm" style={{ gap: 6, minWidth: 0 }}>
                  <div className="flex-row">
                    <span className="accent-dot" style={{ background: course.accentColor }} />
                    <h3 style={{ fontSize: '1.08rem' }} className="truncate">
                      {course.title}
                    </h3>
                  </div>
                  {course.description && (
                    <p style={{ fontSize: 13 }} className="truncate">
                      {course.description}
                    </p>
                  )}
                </div>
                {filterPriority === 'all' && (
                  <span
                    className="drag-handle"
                    title="Drag to reorder"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <GripVertical size={16} />
                  </span>
                )}
              </div>

              <div className="stack-sm" style={{ gap: 6 }}>
                <div className="flex-between" style={{ fontSize: 12.5 }}>
                  <span style={{ fontWeight: 600, color: 'var(--text-primary)' }} className="tabular">
                    {stats.percentComplete}% complete
                  </span>
                  <span className="field-hint tabular">
                    {stats.completedVideos}/{stats.totalVideos} videos • {stats.completedChapters}/{stats.totalChapters} chunks
                  </span>
                </div>
                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{ width: `${stats.percentComplete}%`, background: course.accentColor }}
                  />
                </div>
              </div>

              <div className="course-meta-row">
                <span className={`chip ${course.priority === 'high' ? 'chip-danger' : course.priority === 'medium' ? 'chip-accent' : ''}`}>
                  {course.priority}
                </span>
                <span className="chip tabular">
                  <Clock size={11} /> {formatDuration(stats.remainingEffectiveSec)} left
                </span>
                {course.targetDeadline && (
                  <span className="chip chip-teal tabular">
                    <Calendar size={11} />
                    {stats.dailyPaceMinutes ? `${stats.dailyPaceMinutes}m/day` : course.targetDeadline}
                  </span>
                )}
                {course.tags.slice(0, 3).map((t) => (
                  <span key={t} className="chip">#{t}</span>
                ))}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};

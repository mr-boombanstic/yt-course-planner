import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Edit3,
  ExternalLink,
  GripVertical,
  Play,
  Plus,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { AddVideoModal } from '../components/AddVideoModal';
import { ShareExportModal } from '../components/ShareExportModal';
import { getChapterSourceBadge } from '../lib/chapters';
import { formatDuration, formatTimestamp } from '../lib/format';
import { computeCourseStats } from '../lib/planner';
import { getYouTubeThumbnail } from '../lib/youtube';
import { useApp } from '../state/AppContext';
import { Priority, VideoItem } from '../types/models';

interface Props {
  courseId: string;
}

export const CourseDetailView: React.FC<Props> = ({ courseId }) => {
  const {
    courses,
    modules,
    videos,
    navigate,
    updateCourse,
    deleteCourse,
    createModule,
    updateModule,
    deleteModule,
    reorderVideos,
    deleteVideo,
    toggleChapterComplete,
    settings,
  } = useApp();

  const course = courses.find((c) => c.id === courseId);
  const courseModules = useMemo(
    () => modules.filter((m) => m.courseId === courseId).sort((a, b) => a.order - b.order),
    [modules, courseId]
  );
  const courseVideos = useMemo(
    () => videos.filter((v) => v.courseId === courseId),
    [videos, courseId]
  );

  const [newModTitle, setNewModTitle] = useState('');
  const [addingMod, setAddingMod] = useState(false);
  const [editingModId, setEditingModId] = useState<string | null>(null);
  const [editingModTitle, setEditingModTitle] = useState('');
  const [videoModal, setVideoModal] = useState<{ moduleId: string; editing?: VideoItem } | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [editingMeta, setEditingMeta] = useState(false);
  const [metaTitle, setMetaTitle] = useState(course?.title ?? '');
  const [metaDeadline, setMetaDeadline] = useState(course?.targetDeadline ?? '');
  const [metaPriority, setMetaPriority] = useState<Priority>(course?.priority ?? 'medium');
  const [expandedVideoIds, setExpandedVideoIds] = useState<Set<string>>(new Set());
  const [dragVideo, setDragVideo] = useState<{ id: string; moduleId: string } | null>(null);

  if (!course) {
    return (
      <div className="page-container">
        <div className="empty-inline">
          <p>Course not found.</p>
          <button className="btn btn-secondary btn-sm" onClick={() => navigate({ name: 'courses' })}>
            Back to Courses
          </button>
        </div>
      </div>
    );
  }

  const stats = computeCourseStats(course, courseVideos, course.defaultPlaybackRate || settings.defaultPlaybackRate);

  const toggleExpand = (vid: string) => {
    setExpandedVideoIds((prev) => {
      const next = new Set(prev);
      if (next.has(vid)) next.delete(vid);
      else next.add(vid);
      return next;
    });
  };

  const handleAddModule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newModTitle.trim()) return;
    await createModule(course.id, newModTitle.trim());
    setNewModTitle('');
    setAddingMod(false);
  };

  const handleRenameModule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingModId) return;
    const trimmed = editingModTitle.trim();
    if (!trimmed) return;
    await updateModule(editingModId, { title: trimmed });
    setEditingModId(null);
    setEditingModTitle('');
  };

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!metaTitle.trim()) return;
    await updateCourse(course.id, {
      title: metaTitle.trim(),
      targetDeadline: metaDeadline || undefined,
      priority: metaPriority,
    });
    setEditingMeta(false);
  };

  const handleVideoDrop = async (targetModuleId: string, targetVideoId: string) => {
    if (!dragVideo || dragVideo.moduleId !== targetModuleId || dragVideo.id === targetVideoId) return;
    const modVideos = courseVideos
      .filter((v) => v.moduleId === targetModuleId)
      .sort((a, b) => a.order - b.order);
    const ids = modVideos.map((v) => v.id);
    const from = ids.indexOf(dragVideo.id);
    const to = ids.indexOf(targetVideoId);
    if (from === -1 || to === -1) return;
    ids.splice(from, 1);
    ids.splice(to, 0, dragVideo.id);
    setDragVideo(null);
    await reorderVideos(targetModuleId, ids);
  };

  return (
    <div className="page-container">
      <div>
        <button className="btn btn-ghost btn-sm" onClick={() => navigate({ name: 'courses' })}>
          <ArrowLeft size={15} /> Back to courses
        </button>
      </div>

      <div className="surface stack-md">
        <div className="page-header" style={{ alignItems: 'flex-start' }}>
          <div className="page-header-text" style={{ flex: 1 }}>
            <div className="flex-row flex-wrap">
              <span className="accent-dot" style={{ background: course.accentColor, width: 12, height: 12 }} />
              <h1>{course.title}</h1>
              <span className="chip">{course.priority} priority</span>
            </div>
            {course.description && <p className="page-subtitle">{course.description}</p>}
            <div className="flex-row flex-wrap" style={{ marginTop: 4 }}>
              <span className="chip tabular">
                {stats.completedVideos}/{stats.totalVideos} videos done
              </span>
              <span className="chip chip-teal tabular">
                {stats.completedChapters}/{stats.totalChapters} chunks done
              </span>
              <span className="chip tabular">
                <Clock size={12} /> {formatDuration(stats.remainingEffectiveSec)} left at {course.defaultPlaybackRate || settings.defaultPlaybackRate}×
              </span>
              {course.targetDeadline && (
                <span className="chip chip-accent tabular">
                  <Calendar size={12} /> Due {course.targetDeadline}
                  {stats.dailyPaceMinutes ? ` • ${stats.dailyPaceMinutes}m/day pace` : ''}
                </span>
              )}
            </div>
          </div>
          <div className="header-actions">
            <button
              className="btn btn-primary btn-sm"
              onClick={() => navigate({ name: 'planner', preselectedCourseId: course.id })}
            >
              <Clock size={14} /> Plan session
            </button>
            <button className="btn btn-secondary btn-sm" onClick={() => setShareOpen(true)}>
              <Share2 size={14} /> Share
            </button>
            <button
              className="btn-icon bordered"
              title="Edit course details"
              onClick={() => {
                setMetaTitle(course.title);
                setMetaDeadline(course.targetDeadline ?? '');
                setMetaPriority(course.priority);
                setEditingMeta((v) => !v);
              }}
            >
              <Edit3 size={15} />
            </button>
            <button
              className="btn-icon bordered"
              title="Delete course"
              onClick={async () => {
                if (window.confirm(`Delete "${course.title}" and all its notes & history?`)) {
                  await deleteCourse(course.id);
                  navigate({ name: 'courses' });
                }
              }}
            >
              <Trash2 size={15} style={{ color: 'var(--danger)' }} />
            </button>
          </div>
        </div>

        <div className="stack-sm" style={{ gap: 6 }}>
          <div className="flex-between" style={{ fontSize: 12.5 }}>
            <span style={{ fontWeight: 600 }}>{stats.percentComplete}% Course Progress</span>
            <span className="field-hint tabular">
              {formatDuration(stats.watchedDurationSec)} / {formatDuration(stats.totalDurationSec)}
            </span>
          </div>
          <div className="progress-track lg">
            <div
              className="progress-fill"
              style={{ width: `${stats.percentComplete}%`, background: course.accentColor }}
            />
          </div>
        </div>

        {editingMeta && (
          <form onSubmit={handleSaveMeta} className="surface surface-tight stack-sm" style={{ background: 'var(--bg-elevated)' }}>
            <div className="field-row">
              <div className="field">
                <label className="field-label">Course title</label>
                <input className="input" value={metaTitle} onChange={(e) => setMetaTitle(e.target.value)} required />
              </div>
              <div className="field">
                <label className="field-label">Target deadline</label>
                <input type="date" className="input" value={metaDeadline} onChange={(e) => setMetaDeadline(e.target.value)} />
              </div>
            </div>
            <div className="flex-between flex-wrap">
              <select className="select" style={{ maxWidth: 180 }} value={metaPriority} onChange={(e) => setMetaPriority(e.target.value as Priority)}>
                <option value="high">High priority</option>
                <option value="medium">Medium priority</option>
                <option value="low">Low priority</option>
              </select>
              <div className="flex-row">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingMeta(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary btn-sm">
                  Save
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* Modules & Videos */}
      <div className="section-header">
        <h2 className="section-title">
          Curriculum ({courseModules.length} {courseModules.length === 1 ? 'module' : 'modules'})
        </h2>
        <button className="btn btn-secondary btn-sm" onClick={() => setAddingMod(true)}>
          <Plus size={14} /> Add module
        </button>
      </div>

      {addingMod && (
        <form onSubmit={handleAddModule} className="surface surface-tight flex-row flex-wrap">
          <input
            autoFocus
            className="input"
            style={{ flex: '1 1 180px', minWidth: 0 }}
            placeholder="e.g., Module 2 — State & Architecture"
            value={newModTitle}
            onChange={(e) => setNewModTitle(e.target.value)}
          />
          <button type="submit" className="btn btn-primary btn-sm">
            Create module
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAddingMod(false)}>
            Cancel
          </button>
        </form>
      )}

      <div className="stack-md">
        {courseModules.map((mod) => {
          const modVideos = courseVideos
            .filter((v) => v.moduleId === mod.id)
            .sort((a, b) => a.order - b.order);
          return (
            <section key={mod.id} className="module-card">
              <div className="module-header">
                <div className="stack-sm" style={{ gap: 2, minWidth: 0, flex: 1 }}>
                  {editingModId === mod.id ? (
                    <form onSubmit={handleRenameModule} className="flex-row flex-wrap" style={{ gap: 6 }}>
                      <input
                        className="input"
                        value={editingModTitle}
                        onChange={(e) => setEditingModTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            setEditingModId(null);
                            setEditingModTitle('');
                          }
                        }}
                        aria-label="Module name"
                        autoFocus
                        style={{ flex: '1 1 180px', minWidth: 0, padding: '6px 10px', fontSize: 14 }}
                      />
                      <button
                        type="submit"
                        className="btn btn-primary btn-sm"
                        title="Save module name"
                        aria-label="Save module name"
                        disabled={!editingModTitle.trim()}
                      >
                        <Check size={14} /> Save
                      </button>
                      <button
                        type="button"
                        className="btn-icon"
                        title="Cancel rename"
                        aria-label="Cancel rename"
                        onClick={() => {
                          setEditingModId(null);
                          setEditingModTitle('');
                        }}
                      >
                        <X size={14} />
                      </button>
                    </form>
                  ) : (
                    <h3>{mod.title}</h3>
                  )}
                  <span className="field-hint tabular">
                    {modVideos.length} {modVideos.length === 1 ? 'video' : 'videos'} • {formatDuration(modVideos.reduce((acc, v) => acc + v.durationSec, 0))}
                  </span>
                </div>
                <div className="flex-row">
                  <button
                    className="btn btn-primary btn-sm"
                    onClick={() => setVideoModal({ moduleId: mod.id })}
                  >
                    <Plus size={14} /> Add video
                  </button>
                  {editingModId !== mod.id && (
                    <button
                      className="btn-icon"
                      title="Rename module"
                      aria-label="Rename module"
                      onClick={() => {
                        setEditingModId(mod.id);
                        setEditingModTitle(mod.title);
                      }}
                    >
                      <Edit3 size={14} />
                    </button>
                  )}
                  {courseModules.length > 1 && (
                    <button
                      className="btn-icon"
                      title="Delete module"
                      aria-label="Delete module"
                      onClick={() => {
                        if (window.confirm(`Delete module "${mod.title}" and its videos?`)) {
                          deleteModule(mod.id);
                        }
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>

              {modVideos.length === 0 ? (
                <div style={{ padding: '20px 18px', color: 'var(--text-muted)', fontSize: 13.5 }}>
                  No videos in this module yet. Click “Add video” to paste a YouTube link.
                </div>
              ) : (
                modVideos.map((v) => {
                  const pct = v.durationSec > 0 ? Math.min(100, Math.round((v.lastPositionSec / v.durationSec) * 100)) : 0;
                  const expanded = expandedVideoIds.has(v.id);
                  return (
                    <React.Fragment key={v.id}>
                      <div
                        className={`video-row ${dragVideo?.id === v.id ? 'dragging' : ''}`}
                        draggable
                        onDragStart={() => setDragVideo({ id: v.id, moduleId: mod.id })}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => handleVideoDrop(mod.id, v.id)}
                        onDragEnd={() => setDragVideo(null)}
                      >
                        <span className="drag-handle" title="Drag to reorder">
                          <GripVertical size={15} />
                        </span>
                        <div
                          className="thumb-wrap"
                          style={{ cursor: 'pointer' }}
                          onClick={() => navigate({ name: 'watch', videoId: v.id, startAtSec: v.lastPositionSec })}
                        >
                          <img src={v.thumbnailUrl || getYouTubeThumbnail(v.youtubeId)} alt={v.title} loading="lazy" />
                          <span className="thumb-overlay-time">{formatDuration(v.durationSec)}</span>
                          <div className="thumb-progress-bar">
                            <div style={{ width: `${v.completed ? 100 : pct}%` }} />
                          </div>
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <span
                            className="video-row-title truncate"
                            style={{ cursor: 'pointer' }}
                            onClick={() => navigate({ name: 'watch', videoId: v.id, startAtSec: v.lastPositionSec })}
                          >
                            {v.title}
                          </span>
                          <div className="video-row-meta">
                            {v.completed ? (
                              <span className="chip chip-success">
                                <Check size={11} /> Completed
                              </span>
                            ) : v.lastPositionSec > 0 ? (
                              <span className="chip chip-accent mono">
                                Resume {formatTimestamp(v.lastPositionSec)}
                              </span>
                            ) : (
                              <span className="chip">Not started</span>
                            )}
                            <button
                              type="button"
                              className="chip chip-button"
                              onClick={() => toggleExpand(v.id)}
                            >
                              {expanded ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                              {v.chapters.filter((c) => c.completed).length}/{v.chapters.length} chunks
                            </button>
                            {v.resources.length > 0 && (
                              <span className="chip">{v.resources.length} link(s)</span>
                            )}
                          </div>
                        </div>
                        <div className="video-row-actions">
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={() => navigate({ name: 'watch', videoId: v.id, startAtSec: v.lastPositionSec })}
                          >
                            <Play size={13} /> Watch
                          </button>
                          <button
                            className="btn-icon"
                            title="Edit video"
                            onClick={() => setVideoModal({ moduleId: mod.id, editing: v })}
                          >
                            <Edit3 size={14} />
                          </button>
                          <button
                            className="btn-icon"
                            title="Delete video"
                            onClick={() => {
                              if (window.confirm(`Remove "${v.title}" from this course?`)) {
                                deleteVideo(v.id);
                              }
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>

                      {expanded && (
                        <div className="chapter-mini-list">
                          {v.chapters.map((ch) => {
                            const badge = getChapterSourceBadge(ch);
                            return (
                              <div key={ch.id} className="chapter-mini-row">
                                <div className="flex-row" style={{ minWidth: 0 }}>
                                  <button
                                    className={`chapter-check ${ch.completed ? 'checked' : ''}`}
                                    onClick={() => toggleChapterComplete(v.id, ch.id, !ch.completed)}
                                    aria-label={`Mark ${ch.title} complete`}
                                  >
                                    {ch.completed && <Check size={12} />}
                                  </button>
                                  <button
                                    className="btn-ghost"
                                    style={{ border: 'none', padding: 0, textAlign: 'left', fontSize: 12.8 }}
                                    onClick={() => navigate({ name: 'watch', videoId: v.id, startAtSec: ch.startSec })}
                                  >
                                    {ch.title}
                                  </button>
                                </div>
                                <div className="flex-row" style={{ flexShrink: 0 }}>
                                  <span className={badge.className} style={{ fontSize: 10, padding: '1px 6px' }}>
                                    {badge.label}
                                  </span>
                                  <span className="field-hint mono">
                                    {formatTimestamp(ch.startSec)} – {formatTimestamp(ch.endSec)}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                          {v.resources.length > 0 && (
                            <div className="flex-row flex-wrap" style={{ paddingTop: 6 }}>
                              {v.resources.map((r) => (
                                <a
                                  key={r.id}
                                  href={r.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="chip chip-accent"
                                >
                                  <ExternalLink size={11} /> {r.label}
                                </a>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </section>
          );
        })}
      </div>

      {videoModal && (
        <AddVideoModal
          open
          courseId={course.id}
          moduleId={videoModal.moduleId}
          editingVideo={videoModal.editing}
          onClose={() => setVideoModal(null)}
        />
      )}

      <ShareExportModal open={shareOpen} courseId={course.id} onClose={() => setShareOpen(false)} />
    </div>
  );
};

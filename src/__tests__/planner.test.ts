import { describe, expect, it } from 'vitest';
import { buildSessionPlan, computeCourseStats } from '../lib/planner';
import { Course, VideoItem } from '../types/models';

const courseA: Course = {
  id: 'c1',
  title: 'System Design',
  description: '',
  tags: [],
  priority: 'high',
  accentColor: '#38bdf8',
  defaultPlaybackRate: 1.5,
  order: 0,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

const makeVideo = (id: string, title: string, priority: VideoItem['priority'], chapterLengthsMin: number[]): VideoItem => {
  let cursor = 0;
  const chapters = chapterLengthsMin.map((m, i) => {
    const startSec = cursor;
    const endSec = cursor + m * 60;
    cursor = endSec;
    return { id: `${id}-ch-${i}`, title: `${title} Ch ${i + 1}`, startSec, endSec, completed: false };
  });
  return {
    id,
    courseId: 'c1',
    moduleId: 'm1',
    youtubeId: 'dQw4w9WgXcQ',
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    title,
    durationSec: cursor,
    order: 0,
    priority,
    tags: [],
    chapters,
    resources: [],
    lastPositionSec: 0,
    watchedSec: 0,
    completed: false,
    createdAt: '2026-12-01T00:00:00Z',
  };
};

describe('Smart Time-Budget Session Planner', () => {
  const videos = [
    makeVideo('v1', 'Caching', 'low', [25, 25]),
    makeVideo('v2', 'Databases', 'high', [20, 20, 20]),
    makeVideo('v3', 'Queues', 'medium', [15, 15, 15]),
  ];

  it('fits whole chapters within 60-minute budget accounting for 1.5x speed', () => {
    const plan = buildSessionPlan({
      budgetMinutes: 60,
      preset: 'complete-chapters',
      playbackRate: 1.5,
      videos,
      courses: [courseA],
    });
    expect(plan.segments.length).toBeGreaterThan(0);
    expect(plan.totalEffectiveSec).toBeLessThanOrEqual(60 * 60 + 45);
    expect(plan.totalRawSec).toBeGreaterThan(plan.totalEffectiveSec);
  });

  it('prioritizes high-priority video first in priority-deadline preset', () => {
    const plan = buildSessionPlan({
      budgetMinutes: 40,
      preset: 'priority-deadline',
      playbackRate: 1,
      videos,
      courses: [courseA],
    });
    expect(plan.segments[0].videoId).toBe('v2');
  });

  it('spreads segments across multiple videos in balanced-mix preset', () => {
    const plan = buildSessionPlan({
      budgetMinutes: 60,
      preset: 'balanced-mix',
      playbackRate: 1,
      videos,
      courses: [courseA],
    });
    const distinct = new Set(plan.segments.map((s) => s.videoId));
    expect(distinct.size).toBeGreaterThanOrEqual(2);
  });

  it('computes accurate course progress and effective remaining time', () => {
    const v = makeVideo('vx', 'Demo', 'medium', [30, 30]);
    v.chapters[0].completed = true;
    v.lastPositionSec = 1800;
    const stats = computeCourseStats(courseA, [v], 1.5);
    expect(stats.percentComplete).toBe(50);
    expect(stats.remainingRawSec).toBe(1800);
    expect(stats.remainingEffectiveSec).toBe(1200);
  });
});

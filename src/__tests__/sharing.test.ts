import { describe, expect, it, vi } from 'vitest';
import {
  buildBackup,
  decodeCourseShareHash,
  encodeCourseShareLink,
  exportBackupJson,
  remapBackupIds,
  validateBackup,
} from '../lib/sharing';
import { computeStreakSummary } from '../lib/streaks';
import { Course, ModuleItem, StudyNote, StudySessionLog, VideoItem } from '../types/models';

describe('Sharing, Backup & Streaks', () => {
  const course: Course = {
    id: 'c1',
    title: 'TypeScript Mastery',
    description: 'Deep dive into TS',
    tags: ['ts'],
    priority: 'high',
    accentColor: '#38bdf8',
    defaultPlaybackRate: 1.25,
    order: 0,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  };
  const mod: ModuleItem = {
    id: 'm1',
    courseId: 'c1',
    title: 'Basics',
    order: 0,
    createdAt: '2026-12-01T00:00:00Z',
  };
  const video: VideoItem = {
    id: 'v1',
    courseId: 'c1',
    moduleId: 'm1',
    youtubeId: '12345678901',
    url: 'https://www.youtube.com/watch?v=12345678901',
    title: 'Generics',
    durationSec: 1800,
    order: 0,
    priority: 'high',
    tags: [],
    chapters: [{ id: 'ch1', title: 'Intro', startSec: 0, endSec: 900, completed: true }],
    resources: [],
    lastPositionSec: 900,
    watchedSec: 900,
    completed: false,
    lastPauseNote: 'Stop before variance',
    createdAt: '2026-12-01T00:00:00Z',
  };
  const note: StudyNote = {
    id: 'n1',
    courseId: 'c1',
    videoId: 'v1',
    timestampSec: 120,
    kind: 'recall',
    content: 'Generics preserve type info.',
    createdAt: '2026-12-26T10:00:00Z',
    updatedAt: '2026-12-26T10:00:00Z',
  };

  it('strips personal progress cleanly when building a share link and roundtrips', () => {
    const backup = buildBackup({
      courses: [course],
      modules: [mod],
      videos: [video],
      notes: [note],
      sessions: [],
      includesProgress: false,
      courseId: 'c1',
    });
    expect(backup.videos[0].lastPositionSec).toBe(0);
    expect(backup.videos[0].chapters[0].completed).toBe(false);
    expect(backup.notes).toHaveLength(0);

    const link = encodeCourseShareLink(backup, 'https://example.com/');
    const hash = link.split('#')[1];
    const decoded = decodeCourseShareHash(`#${hash}`);
    expect(decoded).not.toBeNull();
    expect(decoded?.courses[0].title).toBe('TypeScript Mastery');

    const remapped = remapBackupIds(validateBackup(decoded));
    expect(remapped.courses[0].id).not.toBe('c1');
    expect(remapped.videos[0].courseId).toBe(remapped.courses[0].id);
  });

  it('computes current streak and time saved accurately', () => {
    const now = new Date();
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const sessions: StudySessionLog[] = [
      {
        id: 's1',
        courseId: 'c1',
        videoId: 'v1',
        startedAt: now.toISOString(),
        endedAt: now.toISOString(),
        durationSec: 1800,
        contentSecCovered: 2700,
        playbackRate: 1.5,
        chaptersCompleted: 1,
      },
      {
        id: 's2',
        courseId: 'c1',
        videoId: 'v1',
        startedAt: yesterday.toISOString(),
        endedAt: yesterday.toISOString(),
        durationSec: 1200,
        contentSecCovered: 1800,
        playbackRate: 1.5,
        chaptersCompleted: 1,
      },
    ];
    const summary = computeStreakSummary(sessions, [video], [note], 30);
    expect(summary.currentStreak).toBe(2);
    expect(summary.totalTimeSavedMinutes).toBe(25);
    expect(summary.milestones.some((m) => m.id === 'goal-today' && m.achieved)).toBe(true);
  });

  it('exports backup via browser download and delays URL revocation', async () => {
    vi.useFakeTimers();
    const prevCreate = (URL as unknown as { createObjectURL?: unknown }).createObjectURL;
    const prevRevoke = (URL as unknown as { revokeObjectURL?: unknown }).revokeObjectURL;
    const createMock = vi.fn().mockReturnValue('blob:mock-url');
    const revokeMock = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: createMock, configurable: true, writable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeMock, configurable: true, writable: true });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    try {
      const backup = buildBackup({
        courses: [course],
        modules: [mod],
        videos: [video],
        notes: [note],
        sessions: [],
        includesProgress: true,
      });

      const result = await exportBackupJson(backup, 'studytube test.json');
      expect(result).toEqual({ method: 'browser-download', location: 'studytube-test.json' });
      expect(createMock).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(revokeMock).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1500);
      expect(revokeMock).toHaveBeenCalledWith('blob:mock-url');
    } finally {
      Object.defineProperty(URL, 'createObjectURL', { value: prevCreate, configurable: true, writable: true });
      Object.defineProperty(URL, 'revokeObjectURL', { value: prevRevoke, configurable: true, writable: true });
      clickSpy.mockRestore();
      vi.useRealTimers();
    }
  });
});

import { describe, expect, it } from 'vitest';
import { computeAdjacentSwapUpdates, computeVideoMoveUpdates } from '../lib/reorder';
import { VideoItem } from '../types/models';

function makeVideo(id: string, moduleId: string, order: number): VideoItem {
  return {
    id,
    courseId: 'c1',
    moduleId,
    youtubeId: 'dQw4w9WgXcQ',
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    title: id,
    durationSec: 600,
    order,
    priority: 'medium',
    tags: [],
    chapters: [],
    resources: [],
    lastPositionSec: 0,
    watchedSec: 0,
    completed: false,
    createdAt: '2026-01-01T00:00:00Z',
  };
}

describe('video reorder & cross-module move helpers', () => {
  it('reorders videos within the same module cleanly', () => {
    const videos = [makeVideo('v1', 'm1', 0), makeVideo('v2', 'm1', 1), makeVideo('v3', 'm1', 2)];
    const updates = computeVideoMoveUpdates(videos, 'v3', 'm1', 'v1');
    expect(updates).toEqual([
      { id: 'v3', moduleId: 'm1', order: 0 },
      { id: 'v1', moduleId: 'm1', order: 1 },
      { id: 'v2', moduleId: 'm1', order: 2 },
    ]);
  });

  it('returns empty updates when dropping onto itself', () => {
    const videos = [makeVideo('v1', 'm1', 0), makeVideo('v2', 'm1', 1)];
    expect(computeVideoMoveUpdates(videos, 'v1', 'm1', 'v1')).toEqual([]);
  });

  it('moves a video into an empty module and re-indexes source', () => {
    const videos = [makeVideo('v1', 'm1', 0), makeVideo('v2', 'm1', 1), makeVideo('v3', 'm1', 2)];
    const updates = computeVideoMoveUpdates(videos, 'v2', 'm2');
    expect(updates).toEqual([
      { id: 'v1', moduleId: 'm1', order: 0 },
      { id: 'v3', moduleId: 'm1', order: 1 },
      { id: 'v2', moduleId: 'm2', order: 0 },
    ]);
  });

  it('moves a video before a specific video in another module', () => {
    const videos = [
      makeVideo('v1', 'm1', 0),
      makeVideo('v2', 'm1', 1),
      makeVideo('v3', 'm2', 0),
      makeVideo('v4', 'm2', 1),
    ];
    const updates = computeVideoMoveUpdates(videos, 'v1', 'm2', 'v4');
    expect(updates).toEqual([
      { id: 'v2', moduleId: 'm1', order: 0 },
      { id: 'v3', moduleId: 'm2', order: 0 },
      { id: 'v1', moduleId: 'm2', order: 1 },
      { id: 'v4', moduleId: 'm2', order: 2 },
    ]);
  });

  it('swaps adjacent videos up and down and ignores boundaries', () => {
    const videos = [makeVideo('v1', 'm1', 0), makeVideo('v2', 'm1', 1), makeVideo('v3', 'm1', 2)];
    expect(computeAdjacentSwapUpdates(videos, 'v1', -1)).toEqual([]);
    expect(computeAdjacentSwapUpdates(videos, 'v3', 1)).toEqual([]);
    expect(computeAdjacentSwapUpdates(videos, 'v2', -1)).toEqual([
      { id: 'v2', moduleId: 'm1', order: 0 },
      { id: 'v1', moduleId: 'm1', order: 1 },
      { id: 'v3', moduleId: 'm1', order: 2 },
    ]);
    expect(computeAdjacentSwapUpdates(videos, 'v2', 1)).toEqual([
      { id: 'v1', moduleId: 'm1', order: 0 },
      { id: 'v3', moduleId: 'm1', order: 1 },
      { id: 'v2', moduleId: 'm1', order: 2 },
    ]);
  });
});

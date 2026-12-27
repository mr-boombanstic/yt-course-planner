import { VideoItem } from '../types/models';

export interface VideoOrderUpdate {
  id: string;
  moduleId: string;
  order: number;
}

/**
 * Computes contiguous order updates for reordering a video within the same module
 * or moving it into another module (at an optional target video position).
 */
export function computeVideoMoveUpdates(
  videos: VideoItem[],
  draggedVideoId: string,
  targetModuleId: string,
  targetVideoId?: string
): VideoOrderUpdate[] {
  const dragged = videos.find((v) => v.id === draggedVideoId);
  if (!dragged) return [];

  const sourceModuleId = dragged.moduleId;
  if (sourceModuleId === targetModuleId && draggedVideoId === targetVideoId) {
    return [];
  }

  const updates: VideoOrderUpdate[] = [];

  if (sourceModuleId === targetModuleId) {
    const modVideos = videos
      .filter((v) => v.moduleId === targetModuleId)
      .sort((a, b) => a.order - b.order);
    const ids = modVideos.map((v) => v.id);
    const fromIdx = ids.indexOf(draggedVideoId);
    if (fromIdx === -1) return [];

    let toIdx = targetVideoId ? ids.indexOf(targetVideoId) : ids.length - 1;
    if (toIdx === -1) toIdx = ids.length - 1;
    if (fromIdx === toIdx) return [];

    ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, draggedVideoId);

    ids.forEach((id, idx) => {
      updates.push({ id, moduleId: targetModuleId, order: idx });
    });
    return updates;
  }

  // Cross-module move: re-index source module and insert into target module cleanly.
  const sourceIds = videos
    .filter((v) => v.moduleId === sourceModuleId && v.id !== draggedVideoId)
    .sort((a, b) => a.order - b.order)
    .map((v) => v.id);

  sourceIds.forEach((id, idx) => {
    updates.push({ id, moduleId: sourceModuleId, order: idx });
  });

  const targetIds = videos
    .filter((v) => v.moduleId === targetModuleId && v.id !== draggedVideoId)
    .sort((a, b) => a.order - b.order)
    .map((v) => v.id);

  const insertIdx = targetVideoId ? targetIds.indexOf(targetVideoId) : -1;
  if (insertIdx === -1) {
    targetIds.push(draggedVideoId);
  } else {
    targetIds.splice(insertIdx, 0, draggedVideoId);
  }

  targetIds.forEach((id, idx) => {
    updates.push({ id, moduleId: targetModuleId, order: idx });
  });

  return updates;
}

/**
 * Moves a video one step up (-1) or down (+1) within its module.
 */
export function computeAdjacentSwapUpdates(
  videos: VideoItem[],
  videoId: string,
  direction: -1 | 1
): VideoOrderUpdate[] {
  const target = videos.find((v) => v.id === videoId);
  if (!target) return [];

  const modVideos = videos
    .filter((v) => v.moduleId === target.moduleId)
    .sort((a, b) => a.order - b.order);
  const idx = modVideos.findIndex((v) => v.id === videoId);
  const swapIdx = idx + direction;
  if (idx === -1 || swapIdx < 0 || swapIdx >= modVideos.length) return [];

  const ids = modVideos.map((v) => v.id);
  const [moved] = ids.splice(idx, 1);
  ids.splice(swapIdx, 0, moved);

  return ids.map((id, order) => ({ id, moduleId: target.moduleId, order }));
}

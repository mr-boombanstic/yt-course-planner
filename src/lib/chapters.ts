import { Chapter } from '../types/models';
import { uid } from './format';

/**
 * Splits the chapter containing splitSec into two clean contiguous chapters.
 */
export function splitChapterAt(
  chapters: Chapter[],
  splitSec: number,
  durationSec: number
): Chapter[] {
  const sorted = [...chapters].sort((a, b) => a.startSec - b.startSec);
  const t = Math.floor(Math.max(1, Math.min(durationSec - 1, splitSec)));
  const idx = sorted.findIndex((c) => t > c.startSec + 10 && t < c.endSec - 10);
  if (idx === -1) return sorted;

  const target = sorted[idx];
  const baseTitle = target.title.replace(/\s*\(Part \d+\)$/i, '');
  const first: Chapter = {
    ...target,
    title: `${baseTitle} (Part 1)`,
    endSec: t,
    isAutoChunk: false,
    source: 'manual',
  };
  const second: Chapter = {
    id: uid('ch'),
    title: `${baseTitle} (Part 2)`,
    startSec: t,
    endSec: target.endSec,
    completed: false,
    isAutoChunk: false,
    source: 'manual',
    boundaryNote: 'Split manually',
  };

  const next = [...sorted];
  next.splice(idx, 1, first, second);
  return next;
}

/**
 * Merges chapter at index with the following chapter so split explanations stay together.
 */
export function mergeChapterWithNext(chapters: Chapter[], chapterId: string): Chapter[] {
  const sorted = [...chapters].sort((a, b) => a.startSec - b.startSec);
  const idx = sorted.findIndex((c) => c.id === chapterId);
  if (idx === -1 || idx >= sorted.length - 1) return sorted;

  const curr = sorted[idx];
  const nextCh = sorted[idx + 1];
  const mergedTitle =
    curr.title.replace(/\s*\(Part \d+\)$/i, '') === nextCh.title.replace(/\s*\(Part \d+\)$/i, '')
      ? curr.title.replace(/\s*\(Part \d+\)$/i, '')
      : `${curr.title} + ${nextCh.title}`;

  const merged: Chapter = {
    ...curr,
    title: mergedTitle,
    endSec: nextCh.endSec,
    completed: curr.completed && nextCh.completed,
    isAutoChunk: false,
    source: 'manual',
    boundaryNote: 'Merged manually',
  };

  const out = [...sorted];
  out.splice(idx, 2, merged);
  return out;
}

/**
 * Updates a chapter's title and/or end boundary, automatically shifting the next chapter's startSec
 * so chapters remain gapless and non-overlapping.
 */
export function updateChapterBoundary(
  chapters: Chapter[],
  chapterId: string,
  patch: { title?: string; startSec?: number; endSec?: number },
  durationSec: number
): Chapter[] {
  const sorted = [...chapters].sort((a, b) => a.startSec - b.startSec).map((c) => ({ ...c }));
  const idx = sorted.findIndex((c) => c.id === chapterId);
  if (idx === -1) return sorted;

  const curr = sorted[idx];
  if (patch.title !== undefined && patch.title.trim()) {
    curr.title = patch.title.trim();
  }

  if (patch.startSec !== undefined) {
    const minStart = idx === 0 ? 0 : sorted[idx - 1].startSec + 15;
    const maxStart = curr.endSec - 15;
    const nextStart = Math.max(minStart, Math.min(maxStart, Math.floor(patch.startSec)));
    curr.startSec = nextStart;
    if (idx > 0) sorted[idx - 1].endSec = nextStart;
  }

  if (patch.endSec !== undefined) {
    const minEnd = curr.startSec + 15;
    const maxEnd = idx === sorted.length - 1 ? Math.max(durationSec, minEnd) : sorted[idx + 1].endSec - 15;
    const nextEnd = Math.max(minEnd, Math.min(maxEnd, Math.floor(patch.endSec)));
    curr.endSec = nextEnd;
    if (idx < sorted.length - 1) sorted[idx + 1].startSec = nextEnd;
  }

  curr.isAutoChunk = false;
  curr.source = 'manual';
  return sorted;
}

export function getChapterSourceBadge(ch: Chapter): { label: string; className: string } {
  const src = ch.source ?? (ch.isAutoChunk ? 'auto' : 'creator');
  if (src === 'creator') return { label: 'Creator', className: 'chip chip-success' };
  if (src === 'transcript') return { label: 'Transcript', className: 'chip chip-teal' };
  if (src === 'manual') return { label: 'Edited', className: 'chip chip-accent' };
  return { label: 'Auto-chunk', className: 'chip' };
}

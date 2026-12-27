import {
  Course,
  PlannedSegment,
  PlannerPreset,
  Priority,
  SessionPlan,
  VideoItem,
} from '../types/models';
import { daysUntil, effectiveSeconds, uid } from './format';

const PRIORITY_WEIGHT: Record<Priority, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

interface CandidateSegment {
  video: VideoItem;
  course: Course;
  chapterId?: string;
  chapterTitle: string;
  startSec: number;
  endSec: number;
  rawDurationSec: number;
  effectiveDurationSec: number;
  priorityScore: number;
  isResumeChapter: boolean;
  chapterOrder: number;
}

function getCourseUrgencyBonus(course: Course): number {
  const days = daysUntil(course.targetDeadline);
  if (days === null) return 0;
  if (days <= 0) return 4;
  if (days <= 3) return 3;
  if (days <= 7) return 2;
  if (days <= 14) return 1;
  return 0.4;
}

function buildCandidates(
  videos: VideoItem[],
  coursesById: Map<string, Course>,
  playbackRate: number
): CandidateSegment[] {
  const candidates: CandidateSegment[] = [];

  for (const video of videos) {
    if (video.completed) continue;
    const course = coursesById.get(video.courseId);
    if (!course) continue;

    const rate = playbackRate > 0 ? playbackRate : video.playbackRateOverride || course.defaultPlaybackRate || 1;
    const baseScore =
      PRIORITY_WEIGHT[video.priority] * 2 +
      PRIORITY_WEIGHT[course.priority] +
      getCourseUrgencyBonus(course);

    if (video.chapters.length > 0) {
      const sorted = [...video.chapters].sort((a, b) => a.startSec - b.startSec);
      sorted.forEach((ch, idx) => {
        if (ch.completed) return;
        const isResume =
          video.lastPositionSec > ch.startSec && video.lastPositionSec < ch.endSec - 15;
        const startSec = isResume ? Math.floor(video.lastPositionSec) : ch.startSec;
        const rawDurationSec = Math.max(30, ch.endSec - startSec);
        candidates.push({
          video,
          course,
          chapterId: ch.id,
          chapterTitle: isResume ? `${ch.title} (Resume)` : ch.title,
          startSec,
          endSec: ch.endSec,
          rawDurationSec,
          effectiveDurationSec: effectiveSeconds(rawDurationSec, rate),
          priorityScore: baseScore + (isResume ? 1.5 : 0),
          isResumeChapter: isResume,
          chapterOrder: idx,
        });
      });
    } else {
      const startSec = Math.min(video.durationSec, Math.floor(video.lastPositionSec));
      const rawDurationSec = Math.max(60, video.durationSec - startSec);
      candidates.push({
        video,
        course,
        chapterTitle: startSec > 0 ? 'Continue from last position' : 'Full video',
        startSec,
        endSec: video.durationSec,
        rawDurationSec,
        effectiveDurationSec: effectiveSeconds(rawDurationSec, rate),
        priorityScore: baseScore + (startSec > 0 ? 1.5 : 0),
        isResumeChapter: startSec > 0,
        chapterOrder: 0,
      });
    }
  }

  return candidates;
}

function toPlannedSegment(
  c: CandidateSegment,
  playbackRate: number,
  reason: string,
  overrideEndSec?: number
): PlannedSegment {
  const endSec = overrideEndSec !== undefined ? Math.min(c.endSec, Math.max(c.startSec + 60, overrideEndSec)) : c.endSec;
  const rawDurationSec = Math.max(30, endSec - c.startSec);
  return {
    id: uid('seg'),
    videoId: c.video.id,
    courseId: c.course.id,
    moduleId: c.video.moduleId,
    videoTitle: c.video.title,
    courseTitle: c.course.title,
    chapterId: c.chapterId,
    chapterTitle: overrideEndSec && overrideEndSec < c.endSec - 30 ? `${c.chapterTitle} (portion)` : c.chapterTitle,
    startSec: c.startSec,
    endSec,
    rawDurationSec,
    effectiveDurationSec: effectiveSeconds(rawDurationSec, playbackRate),
    playbackRate,
    reason,
  };
}

/**
 * Generates an optimal study session plan for the given time budget and selected videos.
 */
export function buildSessionPlan(params: {
  budgetMinutes: number;
  preset: PlannerPreset;
  playbackRate: number;
  videos: VideoItem[];
  courses: Course[];
}): SessionPlan {
  const { budgetMinutes, preset, playbackRate, videos, courses } = params;
  const safeRate = playbackRate > 0 ? playbackRate : 1;
  const budgetSec = Math.max(5, budgetMinutes) * 60;
  const coursesById = new Map(courses.map((c) => [c.id, c]));
  const candidates = buildCandidates(videos, coursesById, safeRate);

  const selected: PlannedSegment[] = [];
  let usedEffectiveSec = 0;

  if (candidates.length === 0) {
    return {
      id: uid('plan'),
      budgetMinutes,
      preset,
      playbackRate: safeRate,
      segments: [],
      totalRawSec: 0,
      totalEffectiveSec: 0,
      remainingBudgetSec: budgetSec,
      createdAt: new Date().toISOString(),
    };
  }

  if (preset === 'complete-chapters') {
    // Greedy-then-fill best fit keeping whole chapters intact first, preferring next unwatched chapter per video
    const pool = [...candidates].sort((a, b) => {
      if (a.isResumeChapter !== b.isResumeChapter) return a.isResumeChapter ? -1 : 1;
      // Prefer earlier chapters inside a video to preserve flow, then higher priority
      if (a.video.id === b.video.id) return a.chapterOrder - b.chapterOrder;
      return b.priorityScore - a.priorityScore;
    });

    const pickedIds = new Set<string>();
    // Track next required chapter index per video for clean flow
    const chosenVideos = new Map<string, number>();

    for (let pass = 0; pass < 2; pass++) {
      for (const c of pool) {
        const key = `${c.video.id}:${c.chapterId ?? c.startSec}`;
        if (pickedIds.has(key)) continue;

        const lastIdx = chosenVideos.get(c.video.id);
        if (pass === 0 && lastIdx !== undefined && c.chapterOrder !== lastIdx + 1) continue;

        if (usedEffectiveSec + c.effectiveDurationSec <= budgetSec + 45) {
          const reason = c.isResumeChapter
            ? 'Resume where you left off'
            : pass === 0
              ? 'Complete chapter fits cleanly'
              : 'Fills remaining study window';
          selected.push(toPlannedSegment(c, safeRate, reason));
          pickedIds.add(key);
          chosenVideos.set(c.video.id, c.chapterOrder);
          usedEffectiveSec += c.effectiveDurationSec;
        }
      }
    }

    // If nothing fit whole (e.g., 1 long chapter > budget), slice the best resume/first chapter to fit budget
    if (selected.length === 0) {
      const top = pool[0];
      const slicedRaw = Math.floor(budgetSec * safeRate);
      selected.push(
        toPlannedSegment(top, safeRate, 'Best starting portion for your time window', top.startSec + slicedRaw)
      );
      usedEffectiveSec = selected[0].effectiveDurationSec;
    } else if (budgetSec - usedEffectiveSec >= 300) {
      // Optional top-off if >=5 minutes unused and an unpicked chapter exists
      const leftover = budgetSec - usedEffectiveSec;
      const nextFit = pool.find((c) => !pickedIds.has(`${c.video.id}:${c.chapterId ?? c.startSec}`));
      if (nextFit) {
        const slicedRaw = Math.floor(leftover * safeRate);
        if (slicedRaw >= 180) {
          selected.push(
            toPlannedSegment(
              nextFit,
              safeRate,
              'Start next chapter with leftover time',
              nextFit.startSec + slicedRaw
            )
          );
          usedEffectiveSec += selected[selected.length - 1].effectiveDurationSec;
        }
      }
    }
  } else if (preset === 'priority-deadline') {
    const ordered = [...candidates].sort((a, b) => {
      if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
      if (a.video.id === b.video.id) return a.chapterOrder - b.chapterOrder;
      return a.video.order - b.video.order;
    });

    for (const c of ordered) {
      const remaining = budgetSec - usedEffectiveSec;
      if (remaining < 120) break;

      const reason =
        c.course.targetDeadline && daysUntil(c.course.targetDeadline) !== null
          ? `Urgent deadline + ${c.video.priority} priority`
          : `${c.video.priority[0].toUpperCase()}${c.video.priority.slice(1)} priority focus`;

      if (c.effectiveDurationSec <= remaining + 30) {
        selected.push(toPlannedSegment(c, safeRate, reason));
        usedEffectiveSec += c.effectiveDurationSec;
      } else if (remaining >= 240) {
        const slicedRaw = Math.floor(remaining * safeRate);
        selected.push(toPlannedSegment(c, safeRate, `${reason} (timed stop)`, c.startSec + slicedRaw));
        usedEffectiveSec += selected[selected.length - 1].effectiveDurationSec;
        break;
      }
    }
  } else {
    // Balanced Mix: round-robin across distinct selected videos so every topic moves forward
    const byVideo = new Map<string, CandidateSegment[]>();
    for (const c of candidates) {
      const list = byVideo.get(c.video.id) ?? [];
      list.push(c);
      byVideo.set(c.video.id, list);
    }
    for (const list of byVideo.values()) {
      list.sort((a, b) => a.chapterOrder - b.chapterOrder);
    }

    const queues = Array.from(byVideo.values());
    const perVideoCap = queues.length > 0 ? Math.max(300, budgetSec / queues.length) : budgetSec;
    const videoUsed = new Map<string, number>();

    let progressed = true;
    let round = 0;
    while (progressed && budgetSec - usedEffectiveSec >= 120 && round < 20) {
      progressed = false;
      for (const q of queues) {
        if (q.length === 0) continue;
        const remainingTotal = budgetSec - usedEffectiveSec;
        if (remainingTotal < 120) break;

        const c = q[0];
        const vUsed = videoUsed.get(c.video.id) ?? 0;
        if (round === 0 && vUsed >= perVideoCap && queues.length > 1) continue;

        if (c.effectiveDurationSec <= remainingTotal + 30) {
          if (round === 0 && vUsed > 0 && vUsed + c.effectiveDurationSec > perVideoCap + 180 && queues.length > 1) {
            continue;
          }
          q.shift();
          selected.push(
            toPlannedSegment(
              c,
              safeRate,
              round === 0 ? 'Balanced share for this video' : 'Bonus round with spare time'
            )
          );
          usedEffectiveSec += c.effectiveDurationSec;
          videoUsed.set(c.video.id, vUsed + c.effectiveDurationSec);
          progressed = true;
        } else if (selected.length < queues.length || (round > 0 && remainingTotal >= 240)) {
          const sliceTarget = Math.min(
            remainingTotal,
            round === 0 ? Math.max(240, perVideoCap - vUsed) : remainingTotal
          );
          if (sliceTarget >= 180) {
            q.shift();
            const slicedRaw = Math.floor(sliceTarget * safeRate);
            selected.push(
              toPlannedSegment(
                c,
                safeRate,
                round === 0 ? 'Evenly balanced slice' : 'Fills remaining window',
                c.startSec + slicedRaw
              )
            );
            usedEffectiveSec += selected[selected.length - 1].effectiveDurationSec;
            videoUsed.set(c.video.id, vUsed + selected[selected.length - 1].effectiveDurationSec);
            progressed = true;
          }
        }
      }
      round++;
    }
  }

  const totalRawSec = selected.reduce((acc, s) => acc + s.rawDurationSec, 0);
  const totalEffectiveSec = selected.reduce((acc, s) => acc + s.effectiveDurationSec, 0);

  return {
    id: uid('plan'),
    budgetMinutes,
    preset,
    playbackRate: safeRate,
    segments: selected,
    totalRawSec,
    totalEffectiveSec,
    remainingBudgetSec: Math.max(0, Math.round(budgetSec - totalEffectiveSec)),
    createdAt: new Date().toISOString(),
  };
}

export interface CourseProgressStats {
  totalVideos: number;
  completedVideos: number;
  totalChapters: number;
  completedChapters: number;
  totalDurationSec: number;
  watchedDurationSec: number;
  remainingRawSec: number;
  remainingEffectiveSec: number;
  percentComplete: number;
  dailyPaceMinutes: number | null;
  daysLeft: number | null;
}

export function computeCourseStats(
  course: Course,
  videos: VideoItem[],
  playbackRateOverride?: number
): CourseProgressStats {
  const rate = playbackRateOverride || course.defaultPlaybackRate || 1;
  let totalDurationSec = 0;
  let watchedDurationSec = 0;
  let completedVideos = 0;
  let totalChapters = 0;
  let completedChapters = 0;

  for (const v of videos) {
    totalDurationSec += v.durationSec;
    if (v.completed) {
      completedVideos++;
      watchedDurationSec += v.durationSec;
    } else if (v.chapters.length > 0) {
      const chCompletedSec = v.chapters
        .filter((c) => c.completed)
        .reduce((acc, c) => acc + Math.max(0, c.endSec - c.startSec), 0);
      const posSec = Math.min(v.durationSec, Math.max(v.watchedSec, v.lastPositionSec, chCompletedSec));
      watchedDurationSec += posSec;
    } else {
      watchedDurationSec += Math.min(v.durationSec, Math.max(v.watchedSec, v.lastPositionSec));
    }

    totalChapters += v.chapters.length;
    completedChapters += v.chapters.filter((c) => c.completed).length;
  }

  const remainingRawSec = Math.max(0, totalDurationSec - watchedDurationSec);
  const remainingEffectiveSec = effectiveSeconds(remainingRawSec, rate);
  const percentComplete =
    totalDurationSec > 0 ? Math.min(100, Math.round((watchedDurationSec / totalDurationSec) * 100)) : 0;

  const daysLeft = daysUntil(course.targetDeadline);
  let dailyPaceMinutes: number | null = null;
  if (daysLeft !== null && remainingEffectiveSec > 0) {
    const activeDays = Math.max(1, daysLeft);
    dailyPaceMinutes = Math.ceil(remainingEffectiveSec / 60 / activeDays);
  }

  return {
    totalVideos: videos.length,
    completedVideos,
    totalChapters,
    completedChapters,
    totalDurationSec,
    watchedDurationSec,
    remainingRawSec,
    remainingEffectiveSec,
    percentComplete,
    dailyPaceMinutes,
    daysLeft,
  };
}

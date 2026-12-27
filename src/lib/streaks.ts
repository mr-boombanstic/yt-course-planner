import { StudyNote, StudySessionLog, VideoItem } from '../types/models';
import { toDateKey } from './format';

export interface DailyStudyPoint {
  dateKey: string;
  label: string;
  minutes: number;
  sessions: number;
}

export interface Milestone {
  id: string;
  title: string;
  description: string;
  achieved: boolean;
  progressText: string;
}

export interface StreakSummary {
  currentStreak: number;
  longestStreak: number;
  todayMinutes: number;
  totalMinutes: number;
  totalContentMinutes: number;
  totalTimeSavedMinutes: number;
  last14Days: DailyStudyPoint[];
  last7DaysTotalMinutes: number;
  milestones: Milestone[];
}

export function computeStreakSummary(
  sessions: StudySessionLog[],
  videos: VideoItem[],
  notes: StudyNote[],
  dailyGoalMinutes = 45
): StreakSummary {
  const byDay = new Map<string, { sec: number; count: number }>();
  let totalSec = 0;
  let totalContentSec = 0;

  for (const s of sessions) {
    const key = toDateKey(s.startedAt);
    const prev = byDay.get(key) ?? { sec: 0, count: 0 };
    byDay.set(key, { sec: prev.sec + s.durationSec, count: prev.count + 1 });
    totalSec += s.durationSec;
    totalContentSec += s.contentSecCovered || s.durationSec;
  }

  const today = new Date();
  const todayKey = toDateKey(today);
  const todayMinutes = Math.round((byDay.get(todayKey)?.sec ?? 0) / 60);

  // Build last 14 days series
  const last14Days: DailyStudyPoint[] = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    const key = toDateKey(d);
    const entry = byDay.get(key);
    last14Days.push({
      dateKey: key,
      label: d.toLocaleDateString(undefined, { weekday: 'short' }),
      minutes: Math.round((entry?.sec ?? 0) / 60),
      sessions: entry?.count ?? 0,
    });
  }

  const last7DaysTotalMinutes = last14Days.slice(-7).reduce((acc, p) => acc + p.minutes, 0);

  // Compute current streak (count backwards from today; allow yesterday if today has no session yet)
  let currentStreak = 0;
  const cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (!byDay.has(todayKey)) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (byDay.has(toDateKey(cursor))) {
    currentStreak++;
    cursor.setDate(cursor.getDate() - 1);
  }

  // Compute longest streak across all logged days
  const sortedKeys = Array.from(byDay.keys()).sort();
  let longestStreak = 0;
  let run = 0;
  let prevTime: number | null = null;
  for (const key of sortedKeys) {
    const [y, m, d] = key.split('-').map(Number);
    const t = new Date(y, m - 1, d).getTime();
    if (prevTime !== null && Math.round((t - prevTime) / 86400000) === 1) {
      run++;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
    prevTime = t;
  }

  const completedVideos = videos.filter((v) => v.completed).length;
  const completedChapters = videos.reduce(
    (acc, v) => acc + v.chapters.filter((ch) => ch.completed).length,
    0
  );
  const recallNotes =
    notes.filter((n) => n.kind === 'recall').length +
    videos.reduce((acc, v) => acc + v.chapters.filter((ch) => ch.recallAnswer?.trim()).length, 0);

  const totalMinutes = Math.round(totalSec / 60);
  const totalContentMinutes = Math.round(totalContentSec / 60);
  const totalTimeSavedMinutes = Math.max(0, totalContentMinutes - totalMinutes);

  const milestones: Milestone[] = [
    {
      id: 'first-session',
      title: 'First Focus Session',
      description: 'Log your first study session in StudyTube.',
      achieved: sessions.length >= 1,
      progressText: `${Math.min(1, sessions.length)}/1`,
    },
    {
      id: 'chunk-5',
      title: 'Chunk Crusher',
      description: 'Complete 5 bite-sized chapters or chunks.',
      achieved: completedChapters >= 5,
      progressText: `${Math.min(5, completedChapters)}/5`,
    },
    {
      id: 'streak-3',
      title: '3-Day Momentum',
      description: 'Study on 3 consecutive days.',
      achieved: longestStreak >= 3,
      progressText: `${Math.min(3, longestStreak)}/3d`,
    },
    {
      id: 'recall-5',
      title: 'Active Learner',
      description: 'Capture 5 active-recall takeaways.',
      achieved: recallNotes >= 5,
      progressText: `${Math.min(5, recallNotes)}/5`,
    },
    {
      id: 'hours-5',
      title: 'Deep Focus (5h)',
      description: 'Accumulate 300 minutes of focused study.',
      achieved: totalMinutes >= 300,
      progressText: `${Math.min(300, totalMinutes)}/300m`,
    },
    {
      id: 'first-video',
      title: 'Lesson Finished',
      description: 'Complete a full YouTube video lesson.',
      achieved: completedVideos >= 1,
      progressText: `${Math.min(1, completedVideos)}/1`,
    },
    {
      id: 'goal-today',
      title: 'Daily Goal Met',
      description: `Hit your ${dailyGoalMinutes}-minute daily study goal.`,
      achieved: todayMinutes >= dailyGoalMinutes,
      progressText: `${todayMinutes}/${dailyGoalMinutes}m`,
    },
  ];

  return {
    currentStreak,
    longestStreak,
    todayMinutes,
    totalMinutes,
    totalContentMinutes,
    totalTimeSavedMinutes,
    last14Days,
    last7DaysTotalMinutes,
    milestones,
  };
}

export type Priority = 'high' | 'medium' | 'low';

export type PlannerPreset = 'complete-chapters' | 'priority-deadline' | 'balanced-mix';

export type NoteKind = 'note' | 'bookmark' | 'revisit' | 'recall';

export interface ResourceLink {
  id: string;
  label: string;
  url: string;
  kind?: 'docs' | 'repo' | 'article' | 'slides' | 'other';
}

export type ChapterSource = 'creator' | 'transcript' | 'auto' | 'manual';

export interface Chapter {
  id: string;
  title: string;
  startSec: number;
  endSec: number;
  completed: boolean;
  completedAt?: string;
  isAutoChunk?: boolean;
  source?: ChapterSource;
  boundaryNote?: string;
  recallAnswer?: string;
}

export interface VideoItem {
  id: string;
  courseId: string;
  moduleId: string;
  youtubeId: string;
  url: string;
  title: string;
  channelTitle?: string;
  thumbnailUrl?: string;
  durationSec: number;
  order: number;
  priority: Priority;
  tags: string[];
  chapters: Chapter[];
  resources: ResourceLink[];
  // Resume & progress state
  lastPositionSec: number;
  watchedSec: number;
  lastWatchedAt?: string;
  lastPauseNote?: string;
  completed: boolean;
  completedAt?: string;
  playbackRateOverride?: number;
  createdAt: string;
}

export interface ModuleItem {
  id: string;
  courseId: string;
  title: string;
  description?: string;
  order: number;
  createdAt: string;
}

export interface Course {
  id: string;
  title: string;
  description: string;
  tags: string[];
  priority: Priority;
  accentColor: string;
  targetDeadline?: string; // ISO date YYYY-MM-DD
  defaultPlaybackRate: number;
  order: number;
  createdAt: string;
  updatedAt: string;
}

export interface StudyNote {
  id: string;
  courseId: string;
  videoId: string;
  chapterId?: string;
  timestampSec: number;
  kind: NoteKind;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface StudySessionLog {
  id: string;
  courseId: string;
  videoId: string;
  startedAt: string;
  endedAt: string;
  durationSec: number; // actual elapsed study time in seconds
  contentSecCovered: number; // video seconds covered (accounts for playback rate)
  playbackRate: number;
  chaptersCompleted: number;
  note?: string;
}

export interface AppSettings {
  id: 'singleton';
  theme: 'dark' | 'light';
  defaultPlaybackRate: number;
  autoChunkMinutes: number; // 10, 12, 15, 20
  pomodoroWorkMinutes: number;
  pomodoroBreakMinutes: number;
  dailyGoalMinutes: number;
  youtubeApiKey: string;
  transcriptHelperUrl: string;
  promptPauseNoteOnExit: boolean;
  promptActiveRecallOnChunk: boolean;
  enableRewards: boolean;
  syncEnabled: boolean;
  lastBackupAt?: string;
}

export interface PlannedSegment {
  id: string;
  videoId: string;
  courseId: string;
  moduleId: string;
  videoTitle: string;
  courseTitle: string;
  chapterId?: string;
  chapterTitle: string;
  startSec: number;
  endSec: number;
  rawDurationSec: number;
  effectiveDurationSec: number; // adjusted for playback rate
  playbackRate: number;
  reason: string;
  completed?: boolean;
}

export interface SessionPlan {
  id: string;
  budgetMinutes: number;
  preset: PlannerPreset;
  playbackRate: number;
  segments: PlannedSegment[];
  totalRawSec: number;
  totalEffectiveSec: number;
  remainingBudgetSec: number;
  createdAt: string;
}

export interface StudyTubeBackup {
  schemaVersion: 1;
  appName: 'StudyTube';
  exportedAt: string;
  includesProgress: boolean;
  courses: Course[];
  modules: ModuleItem[];
  videos: VideoItem[];
  notes: StudyNote[];
  sessions: StudySessionLog[];
}

export interface SyncStatus {
  providerName: string;
  connected: boolean;
  lastSyncedAt?: string;
  message: string;
}

export interface SyncProvider {
  readonly id: string;
  readonly name: string;
  getStatus(): Promise<SyncStatus>;
  push(snapshot: StudyTubeBackup): Promise<void>;
  pull(): Promise<StudyTubeBackup | null>;
}

export type AppView =
  | { name: 'home' }
  | { name: 'courses' }
  | { name: 'course-detail'; courseId: string }
  | { name: 'planner'; preselectedCourseId?: string; preselectedVideoIds?: string[]; initialBudgetMinutes?: number }
  | { name: 'watch'; videoId: string; startAtSec?: number; queue?: PlannedSegment[]; queueIndex?: number }
  | { name: 'notes'; filterKind?: NoteKind | 'all' }
  | { name: 'analytics' }
  | { name: 'settings' };

export const COURSE_ACCENTS = [
  '#38bdf8', // sky
  '#2dd4bf', // teal
  '#34d399', // emerald
  '#f59e0b', // amber
  '#fb7185', // rose
  '#60a5fa', // cobalt
];

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'singleton',
  theme: 'dark',
  defaultPlaybackRate: 1.25,
  autoChunkMinutes: 12,
  pomodoroWorkMinutes: 25,
  pomodoroBreakMinutes: 5,
  dailyGoalMinutes: 45,
  youtubeApiKey: '',
  transcriptHelperUrl: '',
  promptPauseNoteOnExit: true,
  promptActiveRecallOnChunk: true,
  enableRewards: true,
  syncEnabled: false,
};

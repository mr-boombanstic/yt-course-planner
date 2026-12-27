import Dexie, { Table } from 'dexie';
import {
  AppSettings,
  Course,
  DEFAULT_SETTINGS,
  ModuleItem,
  StudyNote,
  StudySessionLog,
  VideoItem,
} from '../types/models';

export class StudyTubeDB extends Dexie {
  courses!: Table<Course, string>;
  modules!: Table<ModuleItem, string>;
  videos!: Table<VideoItem, string>;
  notes!: Table<StudyNote, string>;
  sessions!: Table<StudySessionLog, string>;
  settings!: Table<AppSettings, string>;

  constructor() {
    super('studytube_db');
    this.version(1).stores({
      courses: 'id, order, priority, updatedAt',
      modules: 'id, courseId, order',
      videos: 'id, courseId, moduleId, youtubeId, order, lastWatchedAt, completed',
      notes: 'id, courseId, videoId, kind, timestampSec, createdAt',
      sessions: 'id, courseId, videoId, startedAt',
      settings: 'id',
    });
  }
}

export const db = new StudyTubeDB();

export async function loadAllData() {
  const [courses, modules, videos, notes, sessions, storedSettings] = await Promise.all([
    db.courses.orderBy('order').toArray(),
    db.modules.orderBy('order').toArray(),
    db.videos.orderBy('order').toArray(),
    db.notes.orderBy('createdAt').reverse().toArray(),
    db.sessions.orderBy('startedAt').reverse().toArray(),
    db.settings.get('singleton'),
  ]);

  const settings: AppSettings = { ...DEFAULT_SETTINGS, ...(storedSettings ?? {}) };
  if (!storedSettings) {
    await db.settings.put(settings);
  }

  return { courses, modules, videos, notes, sessions, settings };
}

export async function resetDatabase(): Promise<void> {
  await db.transaction('rw', [db.courses, db.modules, db.videos, db.notes, db.sessions], async () => {
    await Promise.all([
      db.courses.clear(),
      db.modules.clear(),
      db.videos.clear(),
      db.notes.clear(),
      db.sessions.clear(),
    ]);
  });
}

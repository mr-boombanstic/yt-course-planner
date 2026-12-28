import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { launchConfetti } from '../lib/confetti';
import { db, loadAllData, resetDatabase } from '../lib/db';
import {
  drainExtensionClips,
  resolveExtensionClip,
  syncCoursesToExtensionBridge,
} from '../lib/extensionBridge';
import { uid } from '../lib/format';
import { computeVideoMoveUpdates } from '../lib/reorder';
import { decodeCourseShareHash, remapBackupIds } from '../lib/sharing';
import { isTauriRuntime } from '../lib/transcriptFetcher';
import {
  AppSettings,
  AppView,
  Chapter,
  COURSE_ACCENTS,
  Course,
  DEFAULT_SETTINGS,
  ModuleItem,
  NoteKind,
  Priority,
  ResourceLink,
  StudyNote,
  StudySessionLog,
  StudyTubeBackup,
  VideoItem,
} from '../types/models';

export interface ToastMessage {
  id: string;
  text: string;
  kind: 'info' | 'success' | 'error';
}

export interface CreateCourseVideoInput {
  youtubeId: string;
  url: string;
  title: string;
  channelTitle?: string;
  thumbnailUrl?: string;
  durationSec: number;
  priority?: Priority;
  chapters?: Chapter[];
  lastPositionSec?: number;
  resources?: ResourceLink[];
}

export interface CreateCoursePayload {
  title: string;
  description?: string;
  tags?: string[];
  priority?: Priority;
  accentColor?: string;
  targetDeadline?: string;
  defaultPlaybackRate?: number;
  initialModuleTitle?: string;
  initialVideos?: CreateCourseVideoInput[];
  initialModules?: Array<{
    title: string;
    videos: CreateCourseVideoInput[];
  }>;
}

interface AppContextValue {
  ready: boolean;
  courses: Course[];
  modules: ModuleItem[];
  videos: VideoItem[];
  notes: StudyNote[];
  sessions: StudySessionLog[];
  settings: AppSettings;
  view: AppView;
  navigate: (next: AppView) => void;
  toasts: ToastMessage[];
  toast: (text: string, kind?: ToastMessage['kind']) => void;
  dismissToast: (id: string) => void;
  pendingImport: StudyTubeBackup | null;
  clearPendingImport: () => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  courseWizardOpen: boolean;
  setCourseWizardOpen: (open: boolean) => void;
  // Course CRUD
  createCourse: (payload: CreateCoursePayload) => Promise<Course>;
  updateCourse: (courseId: string, patch: Partial<Course>) => Promise<void>;
  deleteCourse: (courseId: string) => Promise<void>;
  reorderCourses: (orderedIds: string[]) => Promise<void>;
  // Module CRUD
  createModule: (courseId: string, title: string, description?: string) => Promise<ModuleItem>;
  updateModule: (moduleId: string, patch: Partial<ModuleItem>) => Promise<void>;
  deleteModule: (moduleId: string) => Promise<void>;
  reorderModules: (courseId: string, orderedIds: string[]) => Promise<void>;
  // Video CRUD
  addVideo: (params: Omit<VideoItem, 'id' | 'createdAt' | 'order' | 'watchedSec' | 'completed'>) => Promise<VideoItem>;
  updateVideo: (videoId: string, patch: Partial<VideoItem>) => Promise<void>;
  deleteVideo: (videoId: string) => Promise<void>;
  reorderVideos: (moduleId: string, orderedIds: string[]) => Promise<void>;
  moveVideoToModule: (videoId: string, targetModuleId: string, targetVideoId?: string) => Promise<void>;
  saveVideoProgress: (
    videoId: string,
    positionSec: number,
    options?: { pauseNote?: string; completed?: boolean; celebrate?: boolean }
  ) => Promise<void>;
  toggleChapterComplete: (
    videoId: string,
    chapterId: string,
    completed: boolean,
    recallAnswer?: string
  ) => Promise<void>;
  // Notes CRUD
  addNote: (params: {
    courseId: string;
    videoId: string;
    chapterId?: string;
    timestampSec: number;
    kind: NoteKind;
    content: string;
  }) => Promise<StudyNote>;
  updateNote: (noteId: string, patch: Partial<StudyNote>) => Promise<void>;
  deleteNote: (noteId: string) => Promise<void>;
  // Sessions
  logStudySession: (params: Omit<StudySessionLog, 'id'>) => Promise<StudySessionLog>;
  // Settings & Data
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  toggleTheme: () => Promise<void>;
  importBackup: (backup: StudyTubeBackup, mode: 'merge' | 'replace') => Promise<void>;
  clearAllData: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ready, setReady] = useState(false);
  const [courses, setCourses] = useState<Course[]>([]);
  const [modules, setModules] = useState<ModuleItem[]>([]);
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [notes, setNotes] = useState<StudyNote[]>([]);
  const [sessions, setSessions] = useState<StudySessionLog[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [view, setView] = useState<AppView>({ name: 'home' });
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [pendingImport, setPendingImport] = useState<StudyTubeBackup | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [courseWizardOpen, setCourseWizardOpen] = useState(false);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    (text: string, kind: ToastMessage['kind'] = 'info') => {
      const id = uid('toast');
      setToasts((prev) => [...prev.slice(-3), { id, text, kind }]);
      setTimeout(() => dismissToast(id), 3600);
    },
    [dismissToast]
  );

  // Hydrate from IndexedDB on mount + inspect share-link hash
  useEffect(() => {
    let active = true;
    loadAllData()
      .then((data) => {
        if (!active) return;
        setCourses(data.courses);
        setModules(data.modules);
        setVideos(data.videos);
        setNotes(data.notes);
        setSessions(data.sessions);
        setSettings(data.settings);
        document.documentElement.setAttribute('data-theme', data.settings.theme);

        if (window.location.hash.includes('import=')) {
          const decoded = decodeCourseShareHash(window.location.hash);
          if (decoded) {
            setPendingImport(decoded);
            // Clean hash without reload
            window.history.replaceState(null, '', window.location.pathname + window.location.search);
          }
        }
        setReady(true);
      })
      .catch((err) => {
        console.error('Failed to load IndexedDB:', err);
        setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // Apply theme changes to document element
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', settings.theme === 'dark' ? '#0b0d11' : '#f4f6f9');
    }
  }, [settings.theme]);

  // Global Cmd/Ctrl+K search shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const navigate = useCallback((next: AppView) => {
    setView(next);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const createCourse = useCallback(
    async (payload: CreateCoursePayload): Promise<Course> => {
      const now = new Date().toISOString();
      const course: Course = {
        id: uid('crs'),
        title: payload.title.trim(),
        description: payload.description?.trim() ?? '',
        tags: payload.tags ?? [],
        priority: payload.priority ?? 'medium',
        accentColor: payload.accentColor ?? COURSE_ACCENTS[courses.length % COURSE_ACCENTS.length],
        targetDeadline: payload.targetDeadline || undefined,
        defaultPlaybackRate: payload.defaultPlaybackRate ?? settings.defaultPlaybackRate,
        order: courses.length,
        createdAt: now,
        updatedAt: now,
      };

      await db.courses.put(course);
      setCourses((prev) => [...prev, course]);

      const moduleSpecs =
        payload.initialModules && payload.initialModules.length > 0
          ? payload.initialModules
          : [
              {
                title: payload.initialModuleTitle?.trim() || 'Module 1 — Core Lessons',
                videos: payload.initialVideos ?? [],
              },
            ];

      const newModules: ModuleItem[] = [];
      const newVideos: VideoItem[] = [];

      moduleSpecs.forEach((spec, modIdx) => {
        const mod: ModuleItem = {
          id: uid('mod'),
          courseId: course.id,
          title: spec.title.trim() || `Module ${modIdx + 1}`,
          order: modIdx,
          createdAt: now,
        };
        newModules.push(mod);

        spec.videos.forEach((v, idx) => {
          newVideos.push({
            id: uid('vid'),
            courseId: course.id,
            moduleId: mod.id,
            youtubeId: v.youtubeId,
            url: v.url,
            title: v.title.trim() || `Lesson ${idx + 1}`,
            channelTitle: v.channelTitle,
            thumbnailUrl: v.thumbnailUrl,
            durationSec: Math.max(60, Math.floor(v.durationSec)),
            order: idx,
            priority: v.priority ?? course.priority,
            tags: [],
            chapters: v.chapters ?? [],
            resources: v.resources ?? [],
            lastPositionSec: v.lastPositionSec ?? 0,
            watchedSec: v.lastPositionSec ?? 0,
            completed: false,
            createdAt: now,
          });
        });
      });

      await db.modules.bulkPut(newModules);
      setModules((prev) => [...prev, ...newModules]);

      if (newVideos.length > 0) {
        await db.videos.bulkPut(newVideos);
        setVideos((prev) => [...prev, ...newVideos]);
      }

      toast(`Created course "${course.title}"`, 'success');
      return course;
    },
    [courses.length, settings.defaultPlaybackRate, toast]
  );

  const updateCourse = useCallback(async (courseId: string, patch: Partial<Course>) => {
    const updatedAt = new Date().toISOString();
    await db.courses.update(courseId, { ...patch, updatedAt });
    setCourses((prev) => prev.map((c) => (c.id === courseId ? { ...c, ...patch, updatedAt } : c)));
  }, []);

  const deleteCourse = useCallback(
    async (courseId: string) => {
      await db.transaction('rw', [db.courses, db.modules, db.videos, db.notes, db.sessions], async () => {
        await db.courses.delete(courseId);
        await db.modules.where('courseId').equals(courseId).delete();
        await db.videos.where('courseId').equals(courseId).delete();
        await db.notes.where('courseId').equals(courseId).delete();
        await db.sessions.where('courseId').equals(courseId).delete();
      });
      setCourses((prev) => prev.filter((c) => c.id !== courseId));
      setModules((prev) => prev.filter((m) => m.courseId !== courseId));
      setVideos((prev) => prev.filter((v) => v.courseId !== courseId));
      setNotes((prev) => prev.filter((n) => n.courseId !== courseId));
      setSessions((prev) => prev.filter((s) => s.courseId !== courseId));
      toast('Course deleted', 'info');
    },
    [toast]
  );

  const reorderCourses = useCallback(async (orderedIds: string[]) => {
    const orderMap = new Map(orderedIds.map((id, idx) => [id, idx]));
    await db.transaction('rw', db.courses, async () => {
      for (const [id, order] of orderMap.entries()) {
        await db.courses.update(id, { order });
      }
    });
    setCourses((prev) =>
      [...prev]
        .map((c) => (orderMap.has(c.id) ? { ...c, order: orderMap.get(c.id)! } : c))
        .sort((a, b) => a.order - b.order)
    );
  }, []);

  const createModule = useCallback(
    async (courseId: string, title: string, description?: string): Promise<ModuleItem> => {
      const existing = modules.filter((m) => m.courseId === courseId);
      const mod: ModuleItem = {
        id: uid('mod'),
        courseId,
        title: title.trim(),
        description: description?.trim() || undefined,
        order: existing.length,
        createdAt: new Date().toISOString(),
      };
      await db.modules.put(mod);
      setModules((prev) => [...prev, mod]);
      toast(`Added module "${mod.title}"`, 'success');
      return mod;
    },
    [modules, toast]
  );

  const updateModule = useCallback(async (moduleId: string, patch: Partial<ModuleItem>) => {
    await db.modules.update(moduleId, patch);
    setModules((prev) => prev.map((m) => (m.id === moduleId ? { ...m, ...patch } : m)));
  }, []);

  const deleteModule = useCallback(
    async (moduleId: string) => {
      const vidsToDelete = videos.filter((v) => v.moduleId === moduleId).map((v) => v.id);
      await db.transaction('rw', [db.modules, db.videos, db.notes, db.sessions], async () => {
        await db.modules.delete(moduleId);
        await db.videos.where('moduleId').equals(moduleId).delete();
        for (const vid of vidsToDelete) {
          await db.notes.where('videoId').equals(vid).delete();
          await db.sessions.where('videoId').equals(vid).delete();
        }
      });
      const vidSet = new Set(vidsToDelete);
      setModules((prev) => prev.filter((m) => m.id !== moduleId));
      setVideos((prev) => prev.filter((v) => v.moduleId !== moduleId));
      setNotes((prev) => prev.filter((n) => !vidSet.has(n.videoId)));
      setSessions((prev) => prev.filter((s) => !vidSet.has(s.videoId)));
      toast('Module deleted', 'info');
    },
    [videos, toast]
  );

  const reorderModules = useCallback(async (courseId: string, orderedIds: string[]) => {
    const orderMap = new Map(orderedIds.map((id, idx) => [id, idx]));
    await db.transaction('rw', db.modules, async () => {
      for (const [id, order] of orderMap.entries()) {
        await db.modules.update(id, { order });
      }
    });
    setModules((prev) =>
      [...prev]
        .map((m) => (m.courseId === courseId && orderMap.has(m.id) ? { ...m, order: orderMap.get(m.id)! } : m))
        .sort((a, b) => a.order - b.order)
    );
  }, []);

  const addVideo = useCallback(
    async (
      params: Omit<VideoItem, 'id' | 'createdAt' | 'order' | 'watchedSec' | 'completed'>
    ): Promise<VideoItem> => {
      const existing = videos.filter((v) => v.moduleId === params.moduleId);
      const item: VideoItem = {
        ...params,
        id: uid('vid'),
        order: existing.length,
        watchedSec: params.lastPositionSec ?? 0,
        completed: false,
        createdAt: new Date().toISOString(),
      };
      await db.videos.put(item);
      setVideos((prev) => [...prev, item]);
      toast(`Added "${item.title}"`, 'success');
      return item;
    },
    [videos, toast]
  );

  const updateVideo = useCallback(async (videoId: string, patch: Partial<VideoItem>) => {
    await db.videos.update(videoId, patch);
    setVideos((prev) => prev.map((v) => (v.id === videoId ? { ...v, ...patch } : v)));
  }, []);

  const deleteVideo = useCallback(
    async (videoId: string) => {
      await db.transaction('rw', [db.videos, db.notes, db.sessions], async () => {
        await db.videos.delete(videoId);
        await db.notes.where('videoId').equals(videoId).delete();
        await db.sessions.where('videoId').equals(videoId).delete();
      });
      setVideos((prev) => prev.filter((v) => v.id !== videoId));
      setNotes((prev) => prev.filter((n) => n.videoId !== videoId));
      setSessions((prev) => prev.filter((s) => s.videoId !== videoId));
      toast('Video removed', 'info');
    },
    [toast]
  );

  const reorderVideos = useCallback(async (moduleId: string, orderedIds: string[]) => {
    const orderMap = new Map(orderedIds.map((id, idx) => [id, idx]));
    await db.transaction('rw', db.videos, async () => {
      for (const [id, order] of orderMap.entries()) {
        await db.videos.update(id, { order });
      }
    });
    setVideos((prev) =>
      [...prev]
        .map((v) => (v.moduleId === moduleId && orderMap.has(v.id) ? { ...v, order: orderMap.get(v.id)! } : v))
        .sort((a, b) => a.order - b.order)
    );
  }, []);

  const moveVideoToModule = useCallback(
    async (videoId: string, targetModuleId: string, targetVideoId?: string) => {
      const updates = computeVideoMoveUpdates(videos, videoId, targetModuleId, targetVideoId);
      if (updates.length === 0) return;
      const updateMap = new Map(updates.map((u) => [u.id, u]));
      await db.transaction('rw', db.videos, async () => {
        for (const u of updates) {
          await db.videos.update(u.id, { moduleId: u.moduleId, order: u.order });
        }
      });
      setVideos((prev) =>
        [...prev]
          .map((v) => {
            const u = updateMap.get(v.id);
            return u ? { ...v, moduleId: u.moduleId, order: u.order } : v;
          })
          .sort((a, b) => a.order - b.order)
      );
    },
    [videos]
  );

  const saveVideoProgress = useCallback(
    async (
      videoId: string,
      positionSec: number,
      options?: { pauseNote?: string; completed?: boolean; celebrate?: boolean }
    ) => {
      const target = videos.find((v) => v.id === videoId);
      if (!target) return;
      const now = new Date().toISOString();
      const clampedPos = Math.max(0, Math.min(target.durationSec, Math.floor(positionSec)));
      const isComplete = options?.completed ?? (target.completed || clampedPos >= target.durationSec - 10);
      const patch: Partial<VideoItem> = {
        lastPositionSec: clampedPos,
        watchedSec: Math.max(target.watchedSec, clampedPos),
        lastWatchedAt: now,
        completed: isComplete,
        completedAt: isComplete ? target.completedAt ?? now : undefined,
      };
      if (options?.pauseNote !== undefined) {
        patch.lastPauseNote = options.pauseNote;
      }

      await db.videos.update(videoId, patch);
      setVideos((prev) => prev.map((v) => (v.id === videoId ? { ...v, ...patch } : v)));

      if (isComplete && !target.completed && options?.celebrate !== false && settings.enableRewards) {
        launchConfetti();
        toast(`Completed "${target.title}"!`, 'success');
      }
    },
    [videos, settings.enableRewards, toast]
  );

  const toggleChapterComplete = useCallback(
    async (videoId: string, chapterId: string, completed: boolean, recallAnswer?: string) => {
      const target = videos.find((v) => v.id === videoId);
      if (!target) return;
      const now = new Date().toISOString();
      const chapters = target.chapters.map((ch) =>
        ch.id === chapterId
          ? {
              ...ch,
              completed,
              completedAt: completed ? now : undefined,
              recallAnswer: recallAnswer !== undefined ? recallAnswer : ch.recallAnswer,
            }
          : ch
      );
      const allDone = chapters.length > 0 && chapters.every((ch) => ch.completed);
      const completedSec = chapters
        .filter((ch) => ch.completed)
        .reduce((acc, ch) => acc + Math.max(0, ch.endSec - ch.startSec), 0);

      const patch: Partial<VideoItem> = {
        chapters,
        watchedSec: Math.max(target.watchedSec, completedSec),
        lastWatchedAt: now,
        completed: allDone ? true : target.completed && !completed ? false : target.completed,
        completedAt: allDone ? target.completedAt ?? now : completed ? target.completedAt : undefined,
      };

      await db.videos.update(videoId, patch);
      setVideos((prev) => prev.map((v) => (v.id === videoId ? { ...v, ...patch } : v)));

      if (completed && settings.enableRewards) {
        if (allDone) {
          launchConfetti();
          toast(`Finished all chunks of "${target.title}"!`, 'success');
        } else {
          toast('Chunk completed — nice momentum!', 'success');
        }
      }
    },
    [videos, settings.enableRewards, toast]
  );

  const addNote = useCallback(
    async (params: {
      courseId: string;
      videoId: string;
      chapterId?: string;
      timestampSec: number;
      kind: NoteKind;
      content: string;
    }): Promise<StudyNote> => {
      const now = new Date().toISOString();
      const note: StudyNote = {
        id: uid('note'),
        ...params,
        content: params.content.trim(),
        createdAt: now,
        updatedAt: now,
      };
      await db.notes.put(note);
      setNotes((prev) => [note, ...prev]);
      return note;
    },
    []
  );

  const updateNote = useCallback(async (noteId: string, patch: Partial<StudyNote>) => {
    const updatedAt = new Date().toISOString();
    await db.notes.update(noteId, { ...patch, updatedAt });
    setNotes((prev) => prev.map((n) => (n.id === noteId ? { ...n, ...patch, updatedAt } : n)));
  }, []);

  const deleteNote = useCallback(async (noteId: string) => {
    await db.notes.delete(noteId);
    setNotes((prev) => prev.filter((n) => n.id !== noteId));
  }, []);

  const logStudySession = useCallback(
    async (params: Omit<StudySessionLog, 'id'>): Promise<StudySessionLog> => {
      const session: StudySessionLog = {
        ...params,
        id: uid('ses'),
      };
      await db.sessions.put(session);
      setSessions((prev) => [session, ...prev]);
      return session;
    },
    []
  );

  const updateSettings = useCallback(async (patch: Partial<AppSettings>) => {
    const next: AppSettings = { ...settings, ...patch, id: 'singleton' };
    setSettings(next);
    await db.settings.put(next);
  }, [settings]);

  const toggleTheme = useCallback(async () => {
    const nextTheme = settings.theme === 'dark' ? 'light' : 'dark';
    await updateSettings({ theme: nextTheme });
  }, [settings.theme, updateSettings]);

  const importBackup = useCallback(
    async (backup: StudyTubeBackup, mode: 'merge' | 'replace') => {
      const prepared = mode === 'merge' ? remapBackupIds(backup) : backup;
      await db.transaction('rw', [db.courses, db.modules, db.videos, db.notes, db.sessions], async () => {
        if (mode === 'replace') {
          await Promise.all([
            db.courses.clear(),
            db.modules.clear(),
            db.videos.clear(),
            db.notes.clear(),
            db.sessions.clear(),
          ]);
        }
        if (prepared.courses.length) await db.courses.bulkPut(prepared.courses);
        if (prepared.modules.length) await db.modules.bulkPut(prepared.modules);
        if (prepared.videos.length) await db.videos.bulkPut(prepared.videos);
        if (prepared.notes.length) await db.notes.bulkPut(prepared.notes);
        if (prepared.sessions.length) await db.sessions.bulkPut(prepared.sessions);
      });

      const reloaded = await loadAllData();
      setCourses(reloaded.courses);
      setModules(reloaded.modules);
      setVideos(reloaded.videos);
      setNotes(reloaded.notes);
      setSessions(reloaded.sessions);
      toast(
        mode === 'replace'
          ? `Restored ${prepared.courses.length} course(s)`
          : `Imported ${prepared.courses.length} course(s)`,
        'success'
      );
    },
    [toast]
  );

  const clearAllData = useCallback(async () => {
    await resetDatabase();
    setCourses([]);
    setModules([]);
    setVideos([]);
    setNotes([]);
    setSessions([]);
    setView({ name: 'home' });
    toast('All local study data cleared', 'info');
  }, [toast]);

  const bridgeStateRef = useRef({
    courses,
    modules,
    videos,
    settings,
    createCourse,
    createModule,
    addVideo,
    toast,
  });
  bridgeStateRef.current = {
    courses,
    modules,
    videos,
    settings,
    createCourse,
    createModule,
    addVideo,
    toast,
  };

  // Desktop-only: keep local extension bridge course & module dropdowns up to date (no-op on Android & Web).
  useEffect(() => {
    if (!ready || !isTauriRuntime()) return;
    const summaries = courses.map((c) => {
      const courseMods = modules
        .filter((m) => m.courseId === c.id)
        .sort((a, b) => a.order - b.order)
        .map((m) => ({
          id: m.id,
          title: m.title,
          videoCount: videos.filter((v) => v.moduleId === m.id).length,
        }));
      return {
        id: c.id,
        title: c.title,
        videoCount: videos.filter((v) => v.courseId === c.id).length,
        modules: courseMods,
      };
    });
    void syncCoursesToExtensionBridge(summaries);
  }, [ready, courses, modules, videos]);

  // Desktop-only: receive videos sent from the StudyTube Chrome extension and auto-fetch description/transcript.
  useEffect(() => {
    if (!ready || !isTauriRuntime()) return;
    let cancelled = false;
    let busy = false;

    const poll = async () => {
      if (busy || cancelled) return;
      const clips = await drainExtensionClips();
      if (clips.length === 0 || cancelled) return;

      busy = true;
      try {
        for (const clip of clips) {
          if (cancelled) break;
          const st = bridgeStateRef.current;
          st.toast(`Fetching details for "${clip.title || clip.youtubeId}"...`, 'info');
          const resolved = await resolveExtensionClip(clip, st.settings.autoChunkMinutes);
          if (cancelled) break;

          const fresh = bridgeStateRef.current;
          const existingCourse =
            resolved.targetMode === 'existing-course' && resolved.courseId
              ? fresh.courses.find((c) => c.id === resolved.courseId)
              : undefined;

          if (existingCourse) {
            const courseMods = fresh.modules
              .filter((m) => m.courseId === existingCourse.id)
              .sort((a, b) => a.order - b.order);

            let targetMod: ModuleItem | undefined;
            if (resolved.newModuleTitle) {
              targetMod = await fresh.createModule(existingCourse.id, resolved.newModuleTitle);
            } else if (resolved.moduleId) {
              targetMod = courseMods.find((m) => m.id === resolved.moduleId);
            }
            if (!targetMod) {
              targetMod = courseMods[0] ?? (await fresh.createModule(existingCourse.id, 'Module 1 — Core Lessons'));
            }

            await fresh.addVideo({
              courseId: existingCourse.id,
              moduleId: targetMod.id,
              youtubeId: resolved.youtubeId,
              url: resolved.url,
              title: resolved.title,
              channelTitle: resolved.channelTitle,
              thumbnailUrl: resolved.thumbnailUrl,
              durationSec: resolved.durationSec,
              priority: existingCourse.priority,
              tags: [],
              chapters: resolved.chapters,
              resources: [],
              lastPositionSec: resolved.lastPositionSec,
            });
            fresh.toast(
              `Added to "${targetMod.title}" (${resolved.chapters.length} ${resolved.chapterSourceLabel})`,
              'success'
            );
          } else {
            await fresh.createCourse({
              title: resolved.newCourseTitle,
              description: resolved.channelTitle ? `Saved from YouTube · ${resolved.channelTitle}` : 'Saved from Chrome extension',
              tags: ['youtube'],
              priority: 'medium',
              initialModuleTitle: resolved.newModuleTitle,
              initialVideos: [
                {
                  youtubeId: resolved.youtubeId,
                  url: resolved.url,
                  title: resolved.title,
                  channelTitle: resolved.channelTitle,
                  thumbnailUrl: resolved.thumbnailUrl,
                  durationSec: resolved.durationSec,
                  chapters: resolved.chapters,
                  lastPositionSec: resolved.lastPositionSec,
                },
              ],
            });
            fresh.toast(
              `Chapters ready: ${resolved.chapters.length} via ${resolved.chapterSourceLabel}`,
              'success'
            );
          }
        }
      } catch (err) {
        bridgeStateRef.current.toast(
          err instanceof Error ? err.message : 'Failed to add video from Chrome extension',
          'error'
        );
      } finally {
        busy = false;
      }
    };

    const timer = window.setInterval(() => {
      void poll();
    }, 1500);
    void poll();

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [ready]);

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      courses,
      modules,
      videos,
      notes,
      sessions,
      settings,
      view,
      navigate,
      toasts,
      toast,
      dismissToast,
      pendingImport,
      clearPendingImport: () => setPendingImport(null),
      searchOpen,
      setSearchOpen,
      courseWizardOpen,
      setCourseWizardOpen,
      createCourse,
      updateCourse,
      deleteCourse,
      reorderCourses,
      createModule,
      updateModule,
      deleteModule,
      reorderModules,
      addVideo,
      updateVideo,
      deleteVideo,
      reorderVideos,
      moveVideoToModule,
      saveVideoProgress,
      toggleChapterComplete,
      addNote,
      updateNote,
      deleteNote,
      logStudySession,
      updateSettings,
      toggleTheme,
      importBackup,
      clearAllData,
    }),
    [
      ready,
      courses,
      modules,
      videos,
      notes,
      sessions,
      settings,
      view,
      navigate,
      toasts,
      toast,
      dismissToast,
      pendingImport,
      searchOpen,
      courseWizardOpen,
      createCourse,
      updateCourse,
      deleteCourse,
      reorderCourses,
      createModule,
      updateModule,
      deleteModule,
      reorderModules,
      addVideo,
      updateVideo,
      deleteVideo,
      reorderVideos,
      moveVideoToModule,
      saveVideoProgress,
      toggleChapterComplete,
      addNote,
      updateNote,
      deleteNote,
      logStudySession,
      updateSettings,
      toggleTheme,
      importBackup,
      clearAllData,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

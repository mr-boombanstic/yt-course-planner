import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Course, ModuleItem, StudyNote, StudySessionLog, StudyTubeBackup, VideoItem } from '../types/models';
import { uid } from './format';

export function stripProgressFromBackup(backup: StudyTubeBackup): StudyTubeBackup {
  return {
    ...backup,
    includesProgress: false,
    videos: backup.videos.map((v) => ({
      ...v,
      lastPositionSec: 0,
      watchedSec: 0,
      lastWatchedAt: undefined,
      lastPauseNote: undefined,
      completed: false,
      completedAt: undefined,
      chapters: v.chapters.map((ch) => ({
        ...ch,
        completed: false,
        completedAt: undefined,
        recallAnswer: undefined,
      })),
    })),
    notes: [],
    sessions: [],
  };
}

export function buildBackup(params: {
  courses: Course[];
  modules: ModuleItem[];
  videos: VideoItem[];
  notes: StudyNote[];
  sessions: StudySessionLog[];
  includesProgress: boolean;
  courseId?: string;
}): StudyTubeBackup {
  const { courseId, includesProgress } = params;
  const courses = courseId ? params.courses.filter((c) => c.id === courseId) : params.courses;
  const courseIds = new Set(courses.map((c) => c.id));
  const modules = params.modules.filter((m) => courseIds.has(m.courseId));
  const videos = params.videos.filter((v) => courseIds.has(v.courseId));
  const notes = includesProgress ? params.notes.filter((n) => courseIds.has(n.courseId)) : [];
  const sessions = includesProgress ? params.sessions.filter((s) => courseIds.has(s.courseId)) : [];

  const raw: StudyTubeBackup = {
    schemaVersion: 1,
    appName: 'StudyTube',
    exportedAt: new Date().toISOString(),
    includesProgress,
    courses,
    modules,
    videos,
    notes,
    sessions,
  };

  return includesProgress ? raw : stripProgressFromBackup(raw);
}

export interface ExportBackupResult {
  method: 'native-share' | 'browser-download';
  location: string;
  uri?: string;
  shared?: boolean;
}

export function triggerJsonDownload(backup: StudyTubeBackup, filename: string): void {
  const json = JSON.stringify(backup, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Delay revocation so slower mobile browsers finish reading the blob before cleanup.
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Exports a StudyTube JSON backup properly on every platform:
 * - Native Android (Capacitor): writes UTF-8 file to Documents/StudyTube/<filename>
 *   (falling back to Cache if scoped storage rejects Documents) and opens the native Share sheet.
 * - Web / PWA / Desktop: triggers standard browser download with delayed blob URL revocation.
 */
export async function exportBackupJson(
  backup: StudyTubeBackup,
  filename: string
): Promise<ExportBackupResult> {
  const safeName = filename.replace(/[^a-zA-Z0-9._-]+/g, '-');
  let isNative = false;
  try {
    isNative = Capacitor.isNativePlatform();
  } catch {
    isNative = false;
  }

  if (!isNative) {
    triggerJsonDownload(backup, safeName);
    return { method: 'browser-download', location: safeName };
  }

  const json = JSON.stringify(backup, null, 2);
  let targetPath = `StudyTube/${safeName}`;
  let displayLocation = `Documents/StudyTube/${safeName}`;
  let fileUri = '';

  try {
    const written = await Filesystem.writeFile({
      path: targetPath,
      data: json,
      directory: Directory.Documents,
      encoding: Encoding.UTF8,
      recursive: true,
    });
    fileUri = written.uri;
  } catch {
    targetPath = safeName;
    displayLocation = `App Cache/${safeName}`;
    const fallbackWritten = await Filesystem.writeFile({
      path: targetPath,
      data: json,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
      recursive: true,
    });
    fileUri = fallbackWritten.uri;
  }

  let shared = false;
  try {
    await Share.share({
      title: safeName,
      text: 'StudyTube course backup JSON',
      url: fileUri,
      dialogTitle: 'Save or share StudyTube backup',
    });
    shared = true;
  } catch {
    // User dismissed share sheet — file is still saved on device.
    shared = false;
  }

  return {
    method: 'native-share',
    location: displayLocation,
    uri: fileUri,
    shared,
  };
}

export function validateBackup(raw: unknown): StudyTubeBackup {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid backup format: expected a JSON object.');
  }
  const obj = raw as Partial<StudyTubeBackup>;
  if (!Array.isArray(obj.courses) || !Array.isArray(obj.modules) || !Array.isArray(obj.videos)) {
    throw new Error('Invalid StudyTube file: missing courses, modules, or videos arrays.');
  }
  return {
    schemaVersion: 1,
    appName: 'StudyTube',
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    includesProgress: Boolean(obj.includesProgress),
    courses: obj.courses,
    modules: obj.modules,
    videos: obj.videos,
    notes: Array.isArray(obj.notes) ? obj.notes : [],
    sessions: Array.isArray(obj.sessions) ? obj.sessions : [],
  };
}

/**
 * Remaps all entity IDs on import so importing a shared course never collides with existing courses.
 */
export function remapBackupIds(backup: StudyTubeBackup): StudyTubeBackup {
  const courseMap = new Map<string, string>();
  const moduleMap = new Map<string, string>();
  const videoMap = new Map<string, string>();
  const chapterMap = new Map<string, string>();

  const courses: Course[] = backup.courses.map((c) => {
    const newId = uid('crs');
    courseMap.set(c.id, newId);
    return { ...c, id: newId, updatedAt: new Date().toISOString() };
  });

  const modules: ModuleItem[] = backup.modules
    .filter((m) => courseMap.has(m.courseId))
    .map((m) => {
      const newId = uid('mod');
      moduleMap.set(m.id, newId);
      return { ...m, id: newId, courseId: courseMap.get(m.courseId)! };
    });

  const videos: VideoItem[] = backup.videos
    .filter((v) => courseMap.has(v.courseId) && moduleMap.has(v.moduleId))
    .map((v) => {
      const newId = uid('vid');
      videoMap.set(v.id, newId);
      return {
        ...v,
        id: newId,
        courseId: courseMap.get(v.courseId)!,
        moduleId: moduleMap.get(v.moduleId)!,
        chapters: (v.chapters ?? []).map((ch) => {
          const newChId = uid('ch');
          chapterMap.set(ch.id, newChId);
          return { ...ch, id: newChId };
        }),
      };
    });

  const notes: StudyNote[] = (backup.notes ?? [])
    .filter((n) => courseMap.has(n.courseId) && videoMap.has(n.videoId))
    .map((n) => ({
      ...n,
      id: uid('note'),
      courseId: courseMap.get(n.courseId)!,
      videoId: videoMap.get(n.videoId)!,
      chapterId: n.chapterId ? chapterMap.get(n.chapterId) : undefined,
    }));

  const sessions: StudySessionLog[] = (backup.sessions ?? [])
    .filter((s) => courseMap.has(s.courseId) && videoMap.has(s.videoId))
    .map((s) => ({
      ...s,
      id: uid('ses'),
      courseId: courseMap.get(s.courseId)!,
      videoId: videoMap.get(s.videoId)!,
    }));

  return {
    ...backup,
    courses,
    modules,
    videos,
    notes,
    sessions,
  };
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Encodes a single course blueprint (no personal progress) into a compact shareable URL fragment.
 */
export function encodeCourseShareLink(backup: StudyTubeBackup, baseUrl?: string): string {
  const clean = stripProgressFromBackup(backup);
  const json = JSON.stringify(clean);
  const bytes = new TextEncoder().encode(json);
  const encoded = bytesToBase64Url(bytes);
  const origin =
    baseUrl ??
    (typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : 'https://studytube.app/');
  return `${origin}#import=${encoded}`;
}

export function decodeCourseShareHash(hash: string): StudyTubeBackup | null {
  const match = hash.match(/import=([A-Za-z0-9_-]+)/);
  if (!match) return null;
  try {
    const bytes = base64UrlToBytes(match[1]);
    const json = new TextDecoder().decode(bytes);
    return validateBackup(JSON.parse(json));
  } catch {
    return null;
  }
}

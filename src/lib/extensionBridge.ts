import { Chapter } from '../types/models';
import { segmentTranscriptToTopics } from './transcript';
import {
  fetchYouTubeIntel,
  formatChaptersAsDescriptionText,
  isTauriRuntime,
} from './transcriptFetcher';
import {
  buildAutoChunks,
  getYouTubeThumbnail,
  parseChaptersFromDescription,
} from './youtube';

export interface BridgeModuleSummary {
  id: string;
  title: string;
  videoCount: number;
}

export interface BridgeCourseSummary {
  id: string;
  title: string;
  videoCount: number;
  modules: BridgeModuleSummary[];
}

export interface IncomingExtensionClip {
  youtubeId: string;
  url?: string;
  title?: string;
  channelTitle?: string;
  thumbnailUrl?: string;
  durationSec?: number;
  currentTimeSec?: number;
  description?: string;
  targetMode?: 'new-course' | 'existing-course' | string;
  courseId?: string;
  moduleId?: string;
  newModuleTitle?: string;
  newCourseTitle?: string;
}

export interface ResolvedExtensionVideo {
  youtubeId: string;
  url: string;
  title: string;
  channelTitle?: string;
  thumbnailUrl: string;
  durationSec: number;
  lastPositionSec: number;
  chapters: Chapter[];
  chapterSourceLabel: string;
  targetMode: 'new-course' | 'existing-course';
  courseId?: string;
  moduleId?: string;
  newModuleTitle?: string;
  newCourseTitle: string;
}

interface TauriInternals {
  invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

function getTauriInvoker(): TauriInternals['invoke'] | null {
  if (!isTauriRuntime()) return null;
  const win = window as unknown as { __TAURI_INTERNALS__?: TauriInternals };
  return win.__TAURI_INTERNALS__?.invoke ?? null;
}

/**
 * Syncs course list summaries to the desktop-only local loopback bridge (no-op on Android & Web).
 */
export async function syncCoursesToExtensionBridge(courses: BridgeCourseSummary[]): Promise<void> {
  const invoke = getTauriInvoker();
  if (!invoke) return;
  try {
    await invoke('update_extension_courses', { courses });
  } catch {
    // Non-fatal: bridge may not be active
  }
}

/**
 * Drains queued video clips sent by the Chrome extension to the desktop loopback receiver (no-op on Android & Web).
 */
export async function drainExtensionClips(): Promise<IncomingExtensionClip[]> {
  const invoke = getTauriInvoker();
  if (!invoke) return [];
  try {
    const clips = await invoke<IncomingExtensionClip[]>('drain_extension_clips');
    return Array.isArray(clips) ? clips : [];
  } catch {
    return [];
  }
}

/**
 * Resolves full video metadata, description, transcript, and smart topic chapters for a clip
 * sent from the Chrome extension. Prefers: creator chapters -> description timestamps ->
 * pure-code transcript segmentation -> equal auto-chunks.
 */
export async function resolveExtensionClip(
  clip: IncomingExtensionClip,
  autoChunkMinutes: number
): Promise<ResolvedExtensionVideo> {
  const youtubeId = clip.youtubeId.trim();
  let fetchedTitle: string | undefined;
  let fetchedChannel: string | undefined;
  let fetchedDuration: number | undefined;
  let fetchedDescription: string | undefined;
  let fetchedChaptersText = '';
  let fetchedTranscript: string | undefined;

  try {
    const intel = await fetchYouTubeIntel(youtubeId);
    fetchedTitle = intel.title;
    fetchedChannel = intel.channelTitle;
    fetchedDuration = intel.durationSec;
    fetchedDescription = intel.description;
    fetchedTranscript = intel.transcript;
    if (intel.chapters && intel.chapters.length >= 2) {
      fetchedChaptersText = formatChaptersAsDescriptionText(intel.chapters);
    }
  } catch {
    // Gracefully fall back to whatever metadata the Chrome extension already read from YouTube.
  }

  const title = (fetchedTitle || clip.title || 'YouTube Video').trim();
  const channelTitle = fetchedChannel || clip.channelTitle || undefined;
  const durationSec = Math.max(
    60,
    Math.floor(fetchedDuration || clip.durationSec || 900)
  );
  const lastPositionSec = Math.max(
    0,
    Math.min(durationSec - 1, Math.floor(clip.currentTimeSec || 0))
  );

  let chapters: Chapter[] = [];
  let chapterSourceLabel = 'auto-chunks';

  // 1. Structured creator chapters from yt-dlp
  if (fetchedChaptersText) {
    chapters = parseChaptersFromDescription(fetchedChaptersText, durationSec, { minChapters: 2 });
    if (chapters.length >= 2) {
      chapterSourceLabel = 'creator chapters';
    }
  }

  // 2. Description timestamps (from fetched description, then extension DOM description)
  if (chapters.length < 2) {
    const desc = fetchedDescription || clip.description || '';
    if (desc.trim()) {
      chapters = parseChaptersFromDescription(desc, durationSec, { minChapters: 2 });
      if (chapters.length >= 2) {
        chapterSourceLabel = 'description timestamps';
      }
    }
  }

  // 3. Pure-code transcript segmentation (no AI)
  if (chapters.length < 2 && fetchedTranscript?.trim()) {
    const analysis = segmentTranscriptToTopics(fetchedTranscript, {
      totalDurationSec: durationSec,
    });
    if (analysis.chapters.length >= 2) {
      chapters = analysis.chapters;
      chapterSourceLabel = 'transcript topics';
    }
  }

  // 4. Fallback equal auto-chunks
  if (chapters.length === 0) {
    chapters = buildAutoChunks(durationSec, autoChunkMinutes || 12);
    chapterSourceLabel = 'auto-chunks';
  }

  const targetMode: 'new-course' | 'existing-course' =
    clip.targetMode === 'existing-course' && clip.courseId ? 'existing-course' : 'new-course';

  return {
    youtubeId,
    url: `https://www.youtube.com/watch?v=${youtubeId}`,
    title,
    channelTitle,
    thumbnailUrl: clip.thumbnailUrl || getYouTubeThumbnail(youtubeId),
    durationSec,
    lastPositionSec,
    chapters,
    chapterSourceLabel,
    targetMode,
    courseId: targetMode === 'existing-course' ? clip.courseId : undefined,
    moduleId: targetMode === 'existing-course' ? clip.moduleId?.trim() || undefined : undefined,
    newModuleTitle: clip.newModuleTitle?.trim() || undefined,
    newCourseTitle: (clip.newCourseTitle || title).trim() || title,
  };
}

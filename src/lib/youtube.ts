import { Chapter } from '../types/models';
import { parseIsoDuration, parseTimestampToSec, uid } from './format';

export interface ParsedYouTubeLink {
  youtubeId?: string;
  playlistId?: string;
  startSec: number;
  url: string;
}

/**
 * Extracts YouTube video ID, playlist ID, and start timestamp from almost any YouTube URL format.
 */
export function parseYouTubeUrl(input: string): ParsedYouTubeLink | null {
  const raw = input.trim();
  if (!raw) return null;

  // Bare 11-char video ID support
  if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) {
    return {
      youtubeId: raw,
      startSec: 0,
      url: `https://www.youtube.com/watch?v=${raw}`,
    };
  }

  let url: URL;
  try {
    url = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
  } catch {
    return null;
  }

  const host = url.hostname.replace(/^www\./, '').replace(/^m\./, '');
  const isYT =
    host === 'youtube.com' ||
    host === 'youtu.be' ||
    host === 'youtube-nocookie.com' ||
    host === 'music.youtube.com';

  if (!isYT) return null;

  let youtubeId: string | undefined;
  const playlistId = url.searchParams.get('list') ?? undefined;

  if (host === 'youtu.be') {
    const seg = url.pathname.split('/').filter(Boolean)[0];
    if (seg && /^[a-zA-Z0-9_-]{11}$/.test(seg)) youtubeId = seg;
  } else if (url.pathname.startsWith('/shorts/') || url.pathname.startsWith('/embed/') || url.pathname.startsWith('/live/')) {
    const seg = url.pathname.split('/').filter(Boolean)[1];
    if (seg && /^[a-zA-Z0-9_-]{11}$/.test(seg)) youtubeId = seg;
  } else {
    const v = url.searchParams.get('v');
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) youtubeId = v;
  }

  const tParam = url.searchParams.get('t') || url.searchParams.get('start') || '';
  const startSec = tParam ? parseTimestampToSec(tParam) ?? 0 : 0;

  if (!youtubeId && !playlistId) return null;

  const canonical = youtubeId
    ? `https://www.youtube.com/watch?v=${youtubeId}${startSec > 0 ? `&t=${startSec}s` : ''}`
    : `https://www.youtube.com/playlist?list=${playlistId}`;

  return {
    youtubeId,
    playlistId,
    startSec,
    url: canonical,
  };
}

/**
 * Extracts multiple YouTube video URLs from pasted text (one per line or mixed inside text).
 */
export function extractYouTubeUrlsFromText(text: string): ParsedYouTubeLink[] {
  const urlRegex = /(https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be|youtube-nocookie\.com|music\.youtube\.com)\/[^\s"'<>]+)/gi;
  const matches = text.match(urlRegex) ?? [];
  const seen = new Set<string>();
  const results: ParsedYouTubeLink[] = [];

  for (const m of matches) {
    const cleaned = m.replace(/[),.;]+$/, '');
    const parsed = parseYouTubeUrl(cleaned);
    if (!parsed) continue;
    const key = parsed.youtubeId || parsed.playlistId || parsed.url;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(parsed);
  }

  // Also check bare lines with 11-char IDs if no URLs found
  if (results.length === 0) {
    for (const line of text.split(/\r?\n/)) {
      const parsed = parseYouTubeUrl(line.trim());
      if (parsed?.youtubeId && !seen.has(parsed.youtubeId)) {
        seen.add(parsed.youtubeId);
        results.push(parsed);
      }
    }
  }

  return results;
}

export interface RawChapterLine {
  title: string;
  startSec: number;
}

/**
 * Parses pasted YouTube description timestamps into ordered Chapter objects.
 * Supports formats like:
 *   00:00 Intro
 *   1:05:20 - Advanced Hooks
 *   (04:15) State Management
 *   Core Concept 12:30
 */
export function parseChaptersFromDescription(text: string, totalDurationSec?: number): Chapter[] {
  const lines = text.split(/\r?\n/);
  const found: RawChapterLine[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Leading timestamp: "0:00 Title", "[01:23] - Title", "(1:02:03) Title"
    const leadMatch = line.match(/^[\[(]?(\d{1,2}:\d{2}(?::\d{2})?)[\])]?\s*[-–—:|•]?\s*(.+)$/);
    if (leadMatch) {
      const startSec = parseTimestampToSec(leadMatch[1]);
      const title = leadMatch[2].replace(/^[-–—:|•\s]+/, '').trim();
      if (startSec !== null && title) {
        found.push({ startSec, title });
        continue;
      }
    }

    // Trailing timestamp: "Intro - 00:00" or "Intro 01:23:45"
    const trailMatch = line.match(/^(.+?)\s*[-–—:|•]?\s*[\[(]?(\d{1,2}:\d{2}(?::\d{2})?)[\])]?$/);
    if (trailMatch) {
      const startSec = parseTimestampToSec(trailMatch[2]);
      const title = trailMatch[1].replace(/[-–—:|•\s]+$/, '').trim();
      if (startSec !== null && title && !/^\d+$/.test(title)) {
        found.push({ startSec, title });
      }
    }
  }

  if (found.length === 0) return [];

  // Deduplicate by startSec & sort
  const byStart = new Map<number, string>();
  for (const item of found) {
    if (!byStart.has(item.startSec)) {
      byStart.set(item.startSec, item.title);
    }
  }
  const sorted = Array.from(byStart.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([startSec, title]) => ({ startSec, title }));

  const fallbackTotal =
    totalDurationSec && totalDurationSec > sorted[sorted.length - 1].startSec
      ? totalDurationSec
      : sorted[sorted.length - 1].startSec + 300;

  return sorted.map((entry, idx) => {
    const nextStart = sorted[idx + 1]?.startSec ?? fallbackTotal;
    const endSec = Math.max(entry.startSec + 1, nextStart);
    return {
      id: uid('ch'),
      title: entry.title,
      startSec: entry.startSec,
      endSec,
      completed: false,
      isAutoChunk: false,
      source: 'creator',
    };
  });
}

/**
 * Automatically splits a video into bite-sized micro-chunks to beat long-video boredom.
 */
export function buildAutoChunks(durationSec: number, chunkMinutes = 12): Chapter[] {
  const safeDuration = Math.max(60, Math.floor(durationSec));
  const targetChunkSec = Math.max(5, Math.min(30, chunkMinutes)) * 60;

  if (safeDuration <= targetChunkSec * 1.25) {
    return [
      {
        id: uid('ch'),
        title: 'Part 1 — Full lesson',
        startSec: 0,
        endSec: safeDuration,
        completed: false,
        isAutoChunk: true,
        source: 'auto',
      },
    ];
  }

  const chunkCount = Math.max(2, Math.round(safeDuration / targetChunkSec));
  const evenSize = Math.floor(safeDuration / chunkCount);
  const chunks: Chapter[] = [];

  for (let i = 0; i < chunkCount; i++) {
    const startSec = i * evenSize;
    const endSec = i === chunkCount - 1 ? safeDuration : (i + 1) * evenSize;
    chunks.push({
      id: uid('ch'),
      title: `Focus Chunk ${i + 1}`,
      startSec,
      endSec,
      completed: false,
      isAutoChunk: true,
      source: 'auto',
    });
  }

  return chunks;
}

/**
 * Returns YouTube thumbnail URL for a video ID.
 */
export function getYouTubeThumbnail(youtubeId: string): string {
  return `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`;
}

export function getExternalYouTubeUrl(youtubeId: string, startSec = 0): string {
  const t = Math.max(0, Math.floor(startSec));
  return `https://www.youtube.com/watch?v=${youtubeId}${t > 0 ? `&t=${t}s` : ''}`;
}

export interface FetchedVideoMetadata {
  youtubeId: string;
  title: string;
  channelTitle?: string;
  durationSec: number;
  description?: string;
  thumbnailUrl: string;
  chapters: Chapter[];
}

/**
 * Tries to fetch public title/author via YouTube oEmbed (no API key needed).
 * Falls back gracefully on CORS/offline errors.
 */
export async function fetchOEmbedMetadata(
  youtubeId: string
): Promise<{ title?: string; channelTitle?: string } | null> {
  try {
    const target = encodeURIComponent(`https://www.youtube.com/watch?v=${youtubeId}`);
    const res = await fetch(`https://www.youtube.com/oembed?url=${target}&format=json`);
    if (!res.ok) return null;
    const data = (await res.json()) as { title?: string; author_name?: string };
    return {
      title: data.title,
      channelTitle: data.author_name,
    };
  } catch {
    return null;
  }
}

/**
 * Fetches rich video metadata using the user's optional local YouTube Data API v3 key.
 */
export async function fetchVideosViaApi(
  videoIds: string[],
  apiKey: string,
  autoChunkMinutes = 12
): Promise<FetchedVideoMetadata[]> {
  const uniqueIds = Array.from(new Set(videoIds)).filter(Boolean);
  if (!apiKey.trim() || uniqueIds.length === 0) return [];

  const results: FetchedVideoMetadata[] = [];
  // Batch in groups of 50 (YouTube API limit)
  for (let i = 0; i < uniqueIds.length; i += 50) {
    const batch = uniqueIds.slice(i, i + 50);
    const url = new URL('https://www.googleapis.com/youtube/v3/videos');
    url.searchParams.set('part', 'snippet,contentDetails');
    url.searchParams.set('id', batch.join(','));
    url.searchParams.set('key', apiKey.trim());

    const res = await fetch(url.toString());
    if (!res.ok) {
      throw new Error(`YouTube API error (${res.status}). Check your API key in Settings.`);
    }
    const json = (await res.json()) as {
      items?: Array<{
        id: string;
        snippet: {
          title: string;
          channelTitle?: string;
          description?: string;
          thumbnails?: { medium?: { url: string }; high?: { url: string } };
        };
        contentDetails: { duration: string };
      }>;
    };

    for (const item of json.items ?? []) {
      const durationSec = parseIsoDuration(item.contentDetails.duration) || 1200;
      const description = item.snippet.description ?? '';
      const parsedChapters = parseChaptersFromDescription(description, durationSec);
      results.push({
        youtubeId: item.id,
        title: item.snippet.title,
        channelTitle: item.snippet.channelTitle,
        durationSec,
        description,
        thumbnailUrl:
          item.snippet.thumbnails?.high?.url ||
          item.snippet.thumbnails?.medium?.url ||
          getYouTubeThumbnail(item.id),
        chapters: parsedChapters.length > 0 ? parsedChapters : buildAutoChunks(durationSec, autoChunkMinutes),
      });
    }
  }

  return results;
}

/**
 * Fetches all video IDs from a YouTube playlist using the user's optional YouTube Data API v3 key.
 */
export async function fetchPlaylistVideosViaApi(
  playlistId: string,
  apiKey: string,
  autoChunkMinutes = 12,
  maxItems = 50
): Promise<FetchedVideoMetadata[]> {
  if (!apiKey.trim()) {
    throw new Error('Add a YouTube Data API v3 key in Settings to import full playlists.');
  }

  const videoIds: string[] = [];
  let pageToken = '';

  while (videoIds.length < maxItems) {
    const url = new URL('https://www.googleapis.com/youtube/v3/playlistItems');
    url.searchParams.set('part', 'contentDetails');
    url.searchParams.set('playlistId', playlistId);
    url.searchParams.set('maxResults', String(Math.min(50, maxItems - videoIds.length)));
    url.searchParams.set('key', apiKey.trim());
    if (pageToken) url.searchParams.set('pageToken', pageToken);

    const res = await fetch(url.toString());
    if (!res.ok) {
      throw new Error(`Playlist fetch failed (${res.status}). Check playlist visibility and API key.`);
    }
    const json = (await res.json()) as {
      nextPageToken?: string;
      items?: Array<{ contentDetails?: { videoId?: string } }>;
    };

    for (const item of json.items ?? []) {
      const vid = item.contentDetails?.videoId;
      if (vid) videoIds.push(vid);
    }

    if (!json.nextPageToken) break;
    pageToken = json.nextPageToken;
  }

  return fetchVideosViaApi(videoIds, apiKey, autoChunkMinutes);
}

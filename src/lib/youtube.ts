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

export interface ParseChaptersOptions {
  /** Minimum number of valid timestamp entries required (use 2 for noisy full descriptions). Default: 1 */
  minChapters?: number;
}

const TIMESTAMP_CORE = '\\d{1,2}:[0-5]\\d(?::[0-5]\\d)?';
const LEADING_NOISE_RE = /^(?:(?:[-*•·▪▸►▶➤➜→⇒✓✔⏱⏳🕒🕐📌📍🔖🎯🔥💡🚀⚡]+|\uFE0F|\u200D)+|\d{1,3}[.)]\s+|(?:chapter|section|part|topic|lesson|lecture)\s*\d*\s*[:\-–—.]\s*|\s+)+/iu;
const SEPARATOR_CHARS = '[-–—:|•·~/>=]+';

function normalizeDescriptionText(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    // Replace non-breaking / narrow spaces and strip zero-width chars common in YouTube copies
    .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '');
}

function cleanChapterTitle(raw: string): string {
  return raw
    .replace(new RegExp(`^\\s*${SEPARATOR_CHARS}\\s*`), '')
    .replace(/^[-=>\s]+/, '')
    .replace(new RegExp(`\\s*${SEPARATOR_CHARS}\\s*$`), '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isUrlOrClockTime(line: string, matchStart: number, matchEnd: number): boolean {
  const after = line.slice(matchEnd);
  // Ignore "10:00 am" / "5:30 PM" / "12:00pm IST"
  if (/^\s*(?:a\.?m\.?|p\.?m\.?)\b/i.test(after)) return true;
  // Ignore timestamps embedded inside URLs like "https://...12:34..."
  const before = line.slice(0, matchStart);
  if (/https?:\/\/\S*$/i.test(before)) return true;
  return false;
}

/**
 * Parses pasted or API-fetched YouTube description timestamps into ordered Chapter objects.
 * Supports:
 *   00:00 Intro
 *   1:05:20 - Advanced Hooks
 *   (04:15) State Management  /  [04:15] State Management
 *   • 00:00 Intro  /  1. 00:00 Intro  /  ⏱️ 00:00 Intro
 *   00:00 - 05:30 Intro (range format)
 *   Chapter 1: 00:00 Intro  /  00:00 -> Intro  /  00:00 / Intro
 *   Core Concept - 12:30 (trailing timestamp)
 *   Collapsed single-line: "00:00 Intro 05:30 Setup 12:40 Functions"
 */
export function parseChaptersFromDescription(
  text: string,
  totalDurationSec?: number,
  options: ParseChaptersOptions = {}
): Chapter[] {
  const minChapters = options.minChapters ?? 1;
  const normalized = normalizeDescriptionText(text);
  const lines = normalized.split('\n');
  const found: RawChapterLine[] = [];

  const leadingRangeRe = new RegExp(
    `^[\\[(]?(${TIMESTAMP_CORE})[\\])]?\\s*(?:[-–—~]|\\bto\\b)\\s*[\\[(]?(${TIMESTAMP_CORE})[\\])]?\\s*(?:${SEPARATOR_CHARS}|[-=>]+)?\\s*(.+)$`,
    'i'
  );
  const leadingRe = new RegExp(
    `^[\\[(]?(${TIMESTAMP_CORE})[\\])]?\\s*(?:${SEPARATOR_CHARS}|[-=>]+)?\\s*(.+)$`
  );
  const trailingRangeRe = new RegExp(
    `^(.+?)\\s*(?:${SEPARATOR_CHARS}|[-=>]+)?\\s*[\\[(]?(${TIMESTAMP_CORE})[\\])]?\\s*(?:[-–—~]|\\bto\\b)\\s*[\\[(]?${TIMESTAMP_CORE}[\\])]?$`,
    'i'
  );
  const trailingRe = new RegExp(
    `^(.+?)\\s*(?:${SEPARATOR_CHARS}|[-=>]+)?\\s*[\\[(]?(${TIMESTAMP_CORE})[\\])]?$`
  );
  const inlineTokenRe = new RegExp(
    `(?:^|\\s)[\\[(]?(${TIMESTAMP_CORE})[\\])]?(?=\\s|$)`,
    'g'
  );

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Skip pure URL lines
    if (/^https?:\/\/\S+$/i.test(trimmed)) continue;

    // Strip leading bullets, emojis, numbering, and "Chapter 1:" labels
    const stripped = trimmed.replace(LEADING_NOISE_RE, '').trim();
    const candidates = stripped && stripped !== trimmed ? [stripped, trimmed] : [trimmed];

    let matchedLine = false;

    for (const line of candidates) {
      // 1. Multiple inline timestamps collapsed onto one line (e.g., "00:00 Intro 05:30 Setup 12:40 Demo")
      inlineTokenRe.lastIndex = 0;
      const inlineHits: Array<{ startSec: number; start: number; end: number }> = [];
      let m: RegExpExecArray | null;
      while ((m = inlineTokenRe.exec(line)) !== null) {
        const tsText = m[1];
        const tsStart = m.index + m[0].indexOf(tsText);
        const tsEnd = tsStart + tsText.length;
        if (isUrlOrClockTime(line, tsStart, tsEnd)) continue;
        const sec = parseTimestampToSec(tsText);
        if (sec !== null) inlineHits.push({ startSec: sec, start: m.index, end: m.index + m[0].length });
      }
      if (inlineHits.length >= 2) {
        // Avoid mis-parsing a single "00:00 - 05:30 Title" range as 2 separate chapters
        const betweenFirstTwo = line.slice(inlineHits[0].end, inlineHits[1].start).trim();
        const isSingleRange =
          inlineHits.length === 2 && /^(?:[-–—~]|to)$/i.test(betweenFirstTwo);
        if (!isSingleRange) {
          let added = 0;
          for (let i = 0; i < inlineHits.length; i++) {
            const titleSlice = line.slice(inlineHits[i].end, inlineHits[i + 1]?.start ?? line.length);
            const title = cleanChapterTitle(titleSlice);
            if (title) {
              found.push({ startSec: inlineHits[i].startSec, title });
              added++;
            }
          }
          if (added > 0) {
            matchedLine = true;
            break;
          }
        }
      }

      // 2. Leading range: "00:00 - 05:30 Intro"
      const leadRange = line.match(leadingRangeRe);
      if (leadRange) {
        const startSec = parseTimestampToSec(leadRange[1]);
        const title = cleanChapterTitle(leadRange[3]);
        if (startSec !== null && title && !isUrlOrClockTime(line, 0, leadRange[1].length)) {
          found.push({ startSec, title });
          matchedLine = true;
          break;
        }
      }

      // 3. Leading timestamp: "0:00 Title", "[01:23] - Title", "(1:02:03) Title", "0:00 -> Title"
      const leadMatch = line.match(leadingRe);
      if (leadMatch) {
        const startSec = parseTimestampToSec(leadMatch[1]);
        const tsIdx = line.indexOf(leadMatch[1]);
        const title = cleanChapterTitle(leadMatch[2]);
        if (
          startSec !== null &&
          title &&
          !/^https?:\/\/\S+$/i.test(title) &&
          !isUrlOrClockTime(line, tsIdx, tsIdx + leadMatch[1].length)
        ) {
          found.push({ startSec, title });
          matchedLine = true;
          break;
        }
      }

      // 4. Trailing range: "Intro 00:00 - 05:30"
      const trailRange = line.match(trailingRangeRe);
      if (trailRange) {
        const startSec = parseTimestampToSec(trailRange[2]);
        const title = cleanChapterTitle(trailRange[1]);
        if (startSec !== null && title && !/^\d+$/.test(title)) {
          found.push({ startSec, title });
          matchedLine = true;
          break;
        }
      }

      // 5. Trailing timestamp: "Intro - 00:00" or "Intro 01:23:45"
      const trailMatch = line.match(trailingRe);
      if (trailMatch) {
        const tsIdx = line.lastIndexOf(trailMatch[2]);
        const startSec = parseTimestampToSec(trailMatch[2]);
        const title = cleanChapterTitle(trailMatch[1]);
        if (
          startSec !== null &&
          title &&
          !/^\d+$/.test(title) &&
          !isUrlOrClockTime(line, tsIdx, tsIdx + trailMatch[2].length)
        ) {
          found.push({ startSec, title });
          matchedLine = true;
          break;
        }
      }
    }

    if (matchedLine) continue;
  }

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

  if (sorted.length < minChapters) return [];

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
      const parsedChapters = parseChaptersFromDescription(description, durationSec, { minChapters: 2 });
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

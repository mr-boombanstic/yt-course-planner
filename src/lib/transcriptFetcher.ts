import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { formatTimestamp } from './format';

export interface RawFetchedChapter {
  title: string;
  startSec: number;
  endSec: number;
}

export interface FetchedYouTubeIntel {
  youtubeId: string;
  title?: string;
  channelTitle?: string;
  durationSec?: number;
  description?: string;
  chapters: RawFetchedChapter[];
  transcript?: string;
  transcriptLang?: string;
  source: 'yt-dlp' | 'native-http' | 'android-http' | 'helper-server';
  warning?: string;
}

export interface CaptionTrack {
  baseUrl: string;
  languageCode: string;
  kind?: string;
  name?: { simpleText?: string };
}

interface TauriInternals {
  invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    '__TAURI_INTERNALS__' in window &&
    typeof (window as unknown as { __TAURI_INTERNALS__?: TauriInternals }).__TAURI_INTERNALS__?.invoke === 'function'
  );
}

export function isCapacitorAndroidRuntime(): boolean {
  try {
    return typeof window !== 'undefined' && Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export function getActivePlatformLabel(): 'desktop' | 'android' | 'web' {
  if (isTauriRuntime()) return 'desktop';
  if (isCapacitorAndroidRuntime()) return 'android';
  return 'web';
}

/**
 * Formats structured chapters into clean description timestamp lines ("0:00 Intro").
 */
export function formatChaptersAsDescriptionText(chapters: RawFetchedChapter[]): string {
  return chapters
    .filter((ch) => ch.title?.trim() && Number.isFinite(ch.startSec))
    .sort((a, b) => a.startSec - b.startSec)
    .map((ch) => `${formatTimestamp(ch.startSec)} ${ch.title.trim()}`)
    .join('\n');
}

/**
 * Extracts and parses the embedded `ytInitialPlayerResponse` JSON object from YouTube watch HTML
 * using balanced-brace scanning (handles nested strings and escaped quotes safely).
 */
export function extractPlayerResponseFromHtml(html: string): Record<string, unknown> | null {
  const markers = [
    'var ytInitialPlayerResponse = ',
    'window["ytInitialPlayerResponse"] = ',
    'ytInitialPlayerResponse = ',
  ];

  for (const marker of markers) {
    const idx = html.indexOf(marker);
    if (idx === -1) continue;
    const start = html.indexOf('{', idx + marker.length);
    if (start === -1) continue;

    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let i = start; i < html.length; i++) {
      const ch = html[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }

      if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(html.slice(start, i + 1)) as Record<string, unknown>;
          } catch {
            break;
          }
        }
      }
    }
  }

  return null;
}

/**
 * Chooses the best caption track: manual English > auto English > any manual > first track.
 */
export function pickBestCaptionTrack(tracks: CaptionTrack[], preferredLang = 'en'): CaptionTrack | null {
  if (!Array.isArray(tracks) || tracks.length === 0) return null;
  const pref = preferredLang.toLowerCase();

  const manualPref = tracks.find(
    (t) => t.languageCode?.toLowerCase().startsWith(pref) && t.kind !== 'asr'
  );
  if (manualPref) return manualPref;

  const autoPref = tracks.find(
    (t) => t.languageCode?.toLowerCase().startsWith(pref)
  );
  if (autoPref) return autoPref;

  const anyManual = tracks.find((t) => t.kind !== 'asr');
  if (anyManual) return anyManual;

  return tracks[0];
}

/**
 * Converts YouTube's `timedtext?fmt=json3` payload into clean timestamped transcript lines (`0:00 Text`).
 */
export function parseYouTubeJson3ToTranscript(rawJson: string | Record<string, unknown>): string {
  let data: { events?: Array<{ tStartMs?: number; segs?: Array<{ utf8?: string }> }> };
  if (typeof rawJson === 'string') {
    try {
      data = JSON.parse(rawJson);
    } catch {
      return '';
    }
  } else {
    data = rawJson as typeof data;
  }

  const lines: string[] = [];
  for (const ev of data.events ?? []) {
    if (!Array.isArray(ev.segs) || ev.segs.length === 0) continue;
    const text = ev.segs
      .map((s) => s.utf8 ?? '')
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) continue;
    const sec = Math.max(0, Math.floor((ev.tStartMs ?? 0) / 1000));
    lines.push(`${formatTimestamp(sec)} ${text}`);
  }

  return lines.join('\n');
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

/**
 * Fallback parser for YouTube XML timedtext transcripts (`<text start="1.2" dur="3.4">...</text>`).
 */
export function parseYouTubeXmlToTranscript(xml: string): string {
  const lines: string[] = [];
  const regex = /<text[^>]*start="([\d.]+)"[^>]*>([\s\S]*?)<\/text>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xml)) !== null) {
    const startSec = Math.max(0, Math.floor(Number(match[1]) || 0));
    const text = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ''))
      .replace(/\s+/g, ' ')
      .trim();
    if (text) {
      lines.push(`${formatTimestamp(startSec)} ${text}`);
    }
  }
  return lines.join('\n');
}

export interface NormalizedTranscriptFile {
  text: string;
  detectedFormat: 'json3' | 'xml' | 'vtt' | 'srt' | 'sbv' | 'txt';
}

/**
 * Normalizes an uploaded transcript file (.txt, .srt, .vtt, .sbv, .json/.json3, .xml)
 * into clean text accepted by `parseTranscriptText` / `segmentTranscriptToTopics`.
 */
export function normalizeUploadedTranscript(raw: string, filename = ''): NormalizedTranscriptFile {
  const trimmed = raw.replace(/^\uFEFF/, '').trim();
  const ext = filename.toLowerCase().split('.').pop() ?? '';

  if (ext === 'json' || ext === 'json3' || (trimmed.startsWith('{') && trimmed.includes('"events"'))) {
    const converted = parseYouTubeJson3ToTranscript(trimmed);
    if (converted) return { text: converted, detectedFormat: 'json3' };
  }

  if (ext === 'xml' || (trimmed.startsWith('<') && /<text\b[^>]*start="/i.test(trimmed))) {
    const converted = parseYouTubeXmlToTranscript(trimmed);
    if (converted) return { text: converted, detectedFormat: 'xml' };
  }

  if (ext === 'vtt' || /^WEBVTT/i.test(trimmed)) {
    return { text: trimmed, detectedFormat: 'vtt' };
  }

  if (ext === 'srt' || /^\d+\s*\r?\n\d{1,2}:\d{2}:\d{2}[,.]\d+\s*-->/m.test(trimmed)) {
    return { text: trimmed, detectedFormat: 'srt' };
  }

  if (ext === 'sbv' || /^\d{1,2}:\d{2}:\d{2}\.\d+,\d{1,2}:\d{2}:\d{2}\.\d+/m.test(trimmed)) {
    return { text: trimmed, detectedFormat: 'sbv' };
  }

  return { text: trimmed, detectedFormat: 'txt' };
}

async function fetchViaAndroidNative(videoId: string): Promise<FetchedYouTubeIntel> {
  const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=en`;
  const pageRes = await CapacitorHttp.get({
    url: watchUrl,
    headers: {
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });

  if (pageRes.status < 200 || pageRes.status >= 300 || typeof pageRes.data !== 'string') {
    throw new Error(`YouTube watch page request failed (${pageRes.status}).`);
  }

  const player = extractPlayerResponseFromHtml(pageRes.data);
  if (!player) {
    throw new Error('Could not parse YouTube video metadata from page HTML.');
  }

  const details = (player.videoDetails ?? {}) as {
    title?: string;
    author?: string;
    lengthSeconds?: string;
    shortDescription?: string;
  };
  const captions = (player.captions ?? {}) as {
    playerCaptionsTracklistRenderer?: { captionTracks?: CaptionTrack[] };
  };
  const tracks = captions.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  const best = pickBestCaptionTrack(tracks, 'en');

  let transcript: string | undefined;
  let transcriptLang: string | undefined;
  let warning: string | undefined;

  if (best?.baseUrl) {
    transcriptLang = best.languageCode;
    try {
      const json3Url = best.baseUrl.includes('fmt=')
        ? best.baseUrl
        : `${best.baseUrl}&fmt=json3`;
      const capRes = await CapacitorHttp.get({ url: json3Url });
      if (capRes.status >= 200 && capRes.status < 300 && capRes.data) {
        const parsed = parseYouTubeJson3ToTranscript(capRes.data);
        if (parsed) {
          transcript = parsed;
        }
      }
      if (!transcript) {
        const xmlRes = await CapacitorHttp.get({ url: best.baseUrl });
        if (xmlRes.status >= 200 && xmlRes.status < 300 && typeof xmlRes.data === 'string') {
          const parsedXml = parseYouTubeXmlToTranscript(xmlRes.data);
          if (parsedXml) transcript = parsedXml;
        }
      }
    } catch {
      warning = 'Found caption track, but failed to download transcript.';
    }
  } else {
    warning = 'No public captions/transcript found for this video.';
  }

  return {
    youtubeId: videoId,
    title: details.title,
    channelTitle: details.author,
    durationSec: details.lengthSeconds ? Number(details.lengthSeconds) || undefined : undefined,
    description: details.shortDescription,
    chapters: [],
    transcript,
    transcriptLang,
    source: 'android-http',
    warning,
  };
}

async function fetchViaHelperServer(videoId: string, helperUrl: string): Promise<FetchedYouTubeIntel> {
  const base = helperUrl.trim().replace(/\/+$/, '');
  const url = `${base}/video?id=${encodeURIComponent(videoId)}`;
  const res = await fetch(url);
  const data = (await res.json()) as Partial<FetchedYouTubeIntel> & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Helper server returned HTTP ${res.status}.`);
  }
  return {
    youtubeId: videoId,
    title: data.title,
    channelTitle: data.channelTitle,
    durationSec: data.durationSec,
    description: data.description,
    chapters: Array.isArray(data.chapters) ? data.chapters : [],
    transcript: data.transcript,
    transcriptLang: data.transcriptLang,
    source: 'helper-server',
    warning: data.warning,
  };
}

/**
 * Fetches rich video metadata, description, creator chapters, AND transcript automatically:
 *   1. Tauri Desktop (Windows / Linux): invokes Rust `fetch_youtube_intel` (uses local `yt-dlp` first, falls back to native Rust HTTP extraction).
 *   2. Capacitor Android: uses native `CapacitorHttp` (bypasses WebView CORS) to read metadata & captions directly.
 *   3. Web Browser: uses optional local `yt-dlp` helper server (`scripts/transcript-server.py`) if configured in Settings.
 */
export async function fetchYouTubeIntel(
  videoId: string,
  options: { helperUrl?: string } = {}
): Promise<FetchedYouTubeIntel> {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    throw new Error('Invalid YouTube video ID.');
  }

  // 1. Desktop (Tauri v2) — yt-dlp + native Rust HTTP fallback
  if (isTauriRuntime()) {
    const tauri = (window as unknown as { __TAURI_INTERNALS__: TauriInternals }).__TAURI_INTERNALS__;
    return tauri.invoke<FetchedYouTubeIntel>('fetch_youtube_intel', { videoId });
  }

  // 2. Android (Capacitor) — native HTTP bypasses CORS
  if (isCapacitorAndroidRuntime()) {
    return fetchViaAndroidNative(videoId);
  }

  // 3. Web Browser — optional local yt-dlp helper server
  if (options.helperUrl?.trim()) {
    return fetchViaHelperServer(videoId, options.helperUrl);
  }

  throw new Error(
    'Direct transcript auto-fetch is blocked by browser CORS on the web. Paste the transcript manually, start the local yt-dlp helper (`python3 scripts/transcript-server.py`) and set its URL in Settings, or use the Windows/Linux/Android app.'
  );
}

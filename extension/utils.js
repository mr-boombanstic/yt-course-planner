(function (global) {
  'use strict';

  function uid(prefix) {
    return prefix + '_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  }

  function formatTimestamp(sec) {
    const total = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) {
      return h + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
    }
    return m + ':' + String(s).padStart(2, '0');
  }

  function parseTimestampToSec(input) {
    const raw = String(input || '').trim();
    if (!raw) return null;
    if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(raw)) {
      const parts = raw.split(':').map(Number);
      if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
      if (parts.length === 2) {
        if (parts[1] >= 60) return null;
        return parts[0] * 60 + parts[1];
      }
      if (parts[1] >= 60 || parts[2] >= 60) return null;
      return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    return null;
  }

  function parseIsoDuration(iso) {
    if (!iso || typeof iso !== 'string') return 0;
    const match = iso.match(/^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
    if (!match) return 0;
    const d = Number(match[1] || 0);
    const h = Number(match[2] || 0);
    const m = Number(match[3] || 0);
    const s = Number(match[4] || 0);
    return d * 86400 + h * 3600 + m * 60 + s;
  }

  function parseVideoIdFromUrl(urlStr) {
    try {
      const url = new URL(urlStr);
      const host = url.hostname.replace(/^www\./, '').replace(/^m\./, '');
      if (host === 'youtu.be') {
        const seg = url.pathname.split('/').filter(Boolean)[0];
        return seg && /^[a-zA-Z0-9_-]{11}$/.test(seg) ? seg : null;
      }
      if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'music.youtube.com') {
        if (
          url.pathname.startsWith('/shorts/') ||
          url.pathname.startsWith('/embed/') ||
          url.pathname.startsWith('/live/')
        ) {
          const seg = url.pathname.split('/').filter(Boolean)[1];
          return seg && /^[a-zA-Z0-9_-]{11}$/.test(seg) ? seg : null;
        }
        const v = url.searchParams.get('v');
        return v && /^[a-zA-Z0-9_-]{11}$/.test(v) ? v : null;
      }
    } catch {
      return null;
    }
    return null;
  }

  function cleanChapterTitle(title) {
    return String(title || '')
      .replace(/^[\s\-–—:|•·~/>=]+/, '')
      .replace(/[\s\-–—:|•·~/>=]+$/, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function parseChaptersFromDescription(text, totalDurationSec) {
    const raw = String(text || '').replace(/\r\n/g, '\n');
    if (!raw.trim()) return [];

    const tsCore = '\\d{1,2}:[0-5]\\d(?::[0-5]\\d)?';
    const leadingNoise = /^(?:(?:[-*•·▪▸►▶➤➜→⇒✓✔⏱⏳🕒🕐📌📍🔖🎯🔥💡🚀⚡]+|\uFE0F|\u200D)+|\d{1,3}[.)]\s+|(?:chapter|section|part|topic|lesson|lecture)\s*\d*\s*[:\-–—.]\s*|\s+)+/iu;
    const sep = '[-–—:|•·~/>=]+';
    const leadingRangeRe = new RegExp('^[\\[(]?(' + tsCore + ')[\\])]?\\s*(?:[-–—~]|\\bto\\b)\\s*[\\[(]?(' + tsCore + ')[\\])]?\\s*(?:' + sep + ')?\\s*(.+)$', 'i');
    const leadingRe = new RegExp('^[\\[(]?(' + tsCore + ')[\\])]?\\s*(?:' + sep + ')?\\s*(.+)$');
    const trailingRe = new RegExp('^(.+?)\\s+(?:' + sep + ')?\\s*[\\[(]?(' + tsCore + ')[\\])]?$');

    const lines = raw.split('\n');
    const found = [];

    for (let i = 0; i < lines.length; i++) {
      let line = lines[i].trim();
      if (!line || line.length > 220) continue;
      if (/^https?:\/\//i.test(line)) continue;
      line = line.replace(leadingNoise, '').trim();
      if (!line) continue;

      let match = line.match(leadingRangeRe);
      if (match) {
        const startSec = parseTimestampToSec(match[1]);
        const title = cleanChapterTitle(match[3]);
        if (startSec !== null && title.length >= 2 && !/^https?:\/\//i.test(title)) {
          found.push({ startSec, title });
        }
        continue;
      }

      match = line.match(leadingRe);
      if (match) {
        const startSec = parseTimestampToSec(match[1]);
        const title = cleanChapterTitle(match[2]);
        if (startSec !== null && title.length >= 2 && !/^https?:\/\//i.test(title)) {
          found.push({ startSec, title });
        }
        continue;
      }

      match = line.match(trailingRe);
      if (match) {
        const startSec = parseTimestampToSec(match[2]);
        const title = cleanChapterTitle(match[1]);
        if (startSec !== null && title.length >= 2 && !/^https?:\/\//i.test(title)) {
          found.push({ startSec, title });
        }
      }
    }

    const dedup = new Map();
    for (const item of found) {
      if (!dedup.has(item.startSec)) dedup.set(item.startSec, item.title);
    }

    const sorted = Array.from(dedup.entries())
      .map(([startSec, title]) => ({ startSec, title }))
      .sort((a, b) => a.startSec - b.startSec);

    if (sorted.length < 2) return [];

    const maxEnd = Math.max(
      Number(totalDurationSec) || 0,
      sorted[sorted.length - 1].startSec + 60
    );

    return sorted
      .filter((item) => !totalDurationSec || item.startSec < maxEnd)
      .map((item, idx, arr) => ({
        id: uid('ch'),
        title: item.title,
        startSec: item.startSec,
        endSec: idx < arr.length - 1 ? arr[idx + 1].startSec : Math.floor(maxEnd),
        completed: false,
        isAutoChunk: false,
        source: 'creator',
      }))
      .filter((ch) => ch.endSec > ch.startSec);
  }

  function buildAutoChunks(durationSec, chunkMinutes) {
    const total = Math.max(60, Math.floor(Number(durationSec) || 900));
    const step = Math.max(5, Math.min(45, Number(chunkMinutes) || 12)) * 60;
    if (total <= step * 1.15) {
      return [
        {
          id: uid('ch'),
          title: 'Full Lesson',
          startSec: 0,
          endSec: total,
          completed: false,
          isAutoChunk: true,
          source: 'auto',
        },
      ];
    }

    const chunks = [];
    let start = 0;
    let index = 1;
    while (start < total) {
      let end = Math.min(total, start + step);
      if (total - end < step * 0.35) end = total;
      chunks.push({
        id: uid('ch'),
        title: 'Part ' + index,
        startSec: start,
        endSec: end,
        completed: false,
        isAutoChunk: true,
        source: 'auto',
      });
      start = end;
      index++;
    }
    return chunks;
  }

  function buildCourseBackupJson(video, options) {
    const opts = options || {};
    const now = new Date().toISOString();
    const durationSec = Math.max(60, Math.floor(Number(video.durationSec) || 900));
    const startSec = opts.useCurrentTime
      ? Math.max(0, Math.min(durationSec - 1, Math.floor(Number(video.currentTimeSec) || 0)))
      : 0;
    const courseTitle = String(opts.courseTitle || video.title || 'YouTube Course').trim();
    const parsedChapters = parseChaptersFromDescription(video.description || '', durationSec);
    const chapters = parsedChapters.length >= 2
      ? parsedChapters
      : buildAutoChunks(durationSec, opts.chunkMinutes || 12);

    const courseId = uid('crs');
    const moduleId = uid('mod');
    const videoId = uid('vid');
    const thumbnailUrl = video.thumbnailUrl || ('https://i.ytimg.com/vi/' + video.youtubeId + '/hqdefault.jpg');

    return {
      schemaVersion: 1,
      appName: 'StudyTube',
      exportedAt: now,
      includesProgress: startSec > 0,
      courses: [
        {
          id: courseId,
          title: courseTitle,
          description: video.channelTitle ? 'Saved from YouTube · ' + video.channelTitle : 'Saved from YouTube extension',
          tags: ['youtube'],
          priority: 'medium',
          accentColor: '#38bdf8',
          defaultPlaybackRate: 1,
          order: 0,
          createdAt: now,
          updatedAt: now,
        },
      ],
      modules: [
        {
          id: moduleId,
          courseId: courseId,
          title: String(opts.moduleTitle || 'Module 1 — Core Lessons').trim() || 'Module 1 — Core Lessons',
          order: 0,
          createdAt: now,
        },
      ],
      videos: [
        {
          id: videoId,
          courseId: courseId,
          moduleId: moduleId,
          youtubeId: video.youtubeId,
          url: 'https://www.youtube.com/watch?v=' + video.youtubeId,
          title: String(video.title || 'YouTube Video').trim(),
          channelTitle: video.channelTitle || undefined,
          thumbnailUrl: thumbnailUrl,
          durationSec: durationSec,
          order: 0,
          priority: 'medium',
          tags: [],
          chapters: chapters,
          resources: [],
          lastPositionSec: startSec,
          watchedSec: startSec,
          completed: false,
          createdAt: now,
        },
      ],
      notes: [],
      sessions: [],
    };
  }

  function sanitizeFilename(title) {
    const slug = String(title || 'studytube-course')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    return (slug || 'studytube-course') + '.json';
  }

  const api = {
    BRIDGE_BASE_URL: 'http://127.0.0.1:43821',
    formatTimestamp,
    parseTimestampToSec,
    parseIsoDuration,
    parseVideoIdFromUrl,
    parseChaptersFromDescription,
    buildAutoChunks,
    buildCourseBackupJson,
    sanitizeFilename,
  };

  global.StudyTubeExtUtils = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

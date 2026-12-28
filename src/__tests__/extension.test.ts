import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { resolveExtensionClip } from '../lib/extensionBridge';
import { validateBackup } from '../lib/sharing';

interface ExtUtils {
  parseVideoIdFromUrl: (url: string) => string | null;
  parseChaptersFromDescription: (text: string, durationSec?: number) => Array<{
    title: string;
    startSec: number;
    endSec: number;
    source: string;
  }>;
  buildCourseBackupJson: (
    video: Record<string, unknown>,
    options?: Record<string, unknown>
  ) => unknown;
  sanitizeFilename: (title: string) => string;
}

const utilsSource = readFileSync(resolve(__dirname, '../../extension/utils.js'), 'utf8');
const sandbox: { globalThis?: Record<string, unknown>; StudyTubeExtUtils?: ExtUtils; URL: typeof URL } = { URL };
sandbox.globalThis = sandbox;
vm.runInNewContext(utilsSource, sandbox);
const extUtils = sandbox.StudyTubeExtUtils as ExtUtils;

describe('StudyTube Chrome extension utils', () => {
  it('extracts YouTube video IDs from watch, short, embed, and youtu.be URLs', () => {
    expect(extUtils.parseVideoIdFromUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s')).toBe('dQw4w9WgXcQ');
    expect(extUtils.parseVideoIdFromUrl('https://youtu.be/abc123DEF45?si=test')).toBe('abc123DEF45');
    expect(extUtils.parseVideoIdFromUrl('https://www.youtube.com/shorts/xyz987ABC12')).toBe('xyz987ABC12');
    expect(extUtils.parseVideoIdFromUrl('https://www.youtube.com/results?search_query=js')).toBeNull();
    expect(extUtils.parseVideoIdFromUrl('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull();
  });

  it('parses creator timestamps from descriptions (bullets, ranges, separators)', () => {
    const desc = [
      'Learn JS fast!',
      '• 00:00 - Intro',
      '05:30 | Variables & Types',
      '12:00 - 18:45 Functions Deep Dive',
      '18:45 Async/Await',
    ].join('\n');

    const chapters = extUtils.parseChaptersFromDescription(desc, 1800);
    expect(chapters).toHaveLength(4);
    expect(chapters[0]).toMatchObject({ title: 'Intro', startSec: 0, endSec: 330, source: 'creator' });
    expect(chapters[1]).toMatchObject({ title: 'Variables & Types', startSec: 330, endSec: 720 });
    expect(chapters[2]).toMatchObject({ title: 'Functions Deep Dive', startSec: 720, endSec: 1125 });
    expect(chapters[3]).toMatchObject({ title: 'Async/Await', startSec: 1125, endSec: 1800 });
  });

  it('builds a valid StudyTube backup JSON that passes validateBackup', () => {
    const raw = extUtils.buildCourseBackupJson(
      {
        youtubeId: 'dQw4w9WgXcQ',
        title: 'TypeScript Crash Course',
        channelTitle: 'Code Channel',
        durationSec: 1800,
        currentTimeSec: 120,
        description: '0:00 Intro\n10:00 Types\n20:00 Generics',
      },
      { courseTitle: 'TS Mastery', useCurrentTime: true, chunkMinutes: 12 }
    );

    const validated = validateBackup(raw);
    expect(validated.appName).toBe('StudyTube');
    expect(validated.includesProgress).toBe(true);
    expect(validated.courses[0].title).toBe('TS Mastery');
    expect(validated.videos[0].lastPositionSec).toBe(120);
    expect(validated.videos[0].chapters).toHaveLength(3);
    expect(validated.videos[0].chapters[0].title).toBe('Intro');
  });

  it('falls back to auto-chunks when description has no timestamps', () => {
    const raw = extUtils.buildCourseBackupJson(
      {
        youtubeId: 'dQw4w9WgXcQ',
        title: 'Long Talk',
        durationSec: 2400,
        description: 'Just a regular description without chapter markers.',
      },
      { chunkMinutes: 15 }
    );
    const validated = validateBackup(raw);
    expect(validated.videos[0].chapters.length).toBeGreaterThanOrEqual(2);
    expect(validated.videos[0].chapters[0].isAutoChunk).toBe(true);
  });

  it('sanitizes filenames safely', () => {
    expect(extUtils.sanitizeFilename('React 19: Full Course / 2026!')).toBe('react-19-full-course-2026.json');
  });

  it('uses custom moduleTitle in offline Course JSON backup', () => {
    const raw = extUtils.buildCourseBackupJson(
      {
        youtubeId: 'dQw4w9WgXcQ',
        title: 'Hooks Deep Dive',
        durationSec: 900,
      },
      { courseTitle: 'React Course', moduleTitle: 'Module 2 — Hooks' }
    );
    const validated = validateBackup(raw);
    expect(validated.modules[0].title).toBe('Module 2 — Hooks');
  });
});

describe('extensionBridge resolveExtensionClip', () => {
  it('gracefully uses extension metadata, module target, and description chapters when offline/non-Tauri', async () => {
    const resolved = await resolveExtensionClip(
      {
        youtubeId: 'dQw4w9WgXcQ',
        title: 'DOM Extracted Title',
        channelTitle: 'DOM Channel',
        durationSec: 1200,
        currentTimeSec: 95,
        description: '0:00 Setup\n5:00 Basics\n12:00 Project',
        targetMode: 'existing-course',
        courseId: 'crs_123',
        moduleId: 'mod_456',
        newModuleTitle: '  Module 3 — Project  ',
        newCourseTitle: 'My Course',
      },
      12
    );

    expect(resolved.title).toBe('DOM Extracted Title');
    expect(resolved.channelTitle).toBe('DOM Channel');
    expect(resolved.lastPositionSec).toBe(95);
    expect(resolved.chapterSourceLabel).toBe('description timestamps');
    expect(resolved.chapters).toHaveLength(3);
    expect(resolved.targetMode).toBe('existing-course');
    expect(resolved.courseId).toBe('crs_123');
    expect(resolved.moduleId).toBe('mod_456');
    expect(resolved.newModuleTitle).toBe('Module 3 — Project');
    expect(resolved.newCourseTitle).toBe('My Course');
  });
});

import { describe, expect, it } from 'vitest';
import {
  buildAutoChunks,
  extractYouTubeUrlsFromText,
  parseChaptersFromDescription,
  parseYouTubeUrl,
} from '../lib/youtube';
import { parseIsoDuration, parseTimestampToSec } from '../lib/format';

describe('YouTube URL & Timestamp Parsing', () => {
  it('parses standard watch URL with start time', () => {
    const parsed = parseYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=2m15s');
    expect(parsed?.youtubeId).toBe('dQw4w9WgXcQ');
    expect(parsed?.startSec).toBe(135);
  });

  it('parses youtu.be short URL and playlist URL', () => {
    const short = parseYouTubeUrl('https://youtu.be/abc123DEF45?t=90');
    expect(short?.youtubeId).toBe('abc123DEF45');
    expect(short?.startSec).toBe(90);

    const pl = parseYouTubeUrl('https://www.youtube.com/playlist?list=PL1234567890');
    expect(pl?.playlistId).toBe('PL1234567890');
    expect(pl?.youtubeId).toBeUndefined();
  });

  it('extracts multiple unique URLs from mixed text', () => {
    const text = `
      First video: https://www.youtube.com/watch?v=11111111111
      Duplicate: https://youtu.be/11111111111
      Second video: https://youtu.be/22222222222?t=45
    `;
    const list = extractYouTubeUrlsFromText(text);
    expect(list.map((x) => x.youtubeId)).toEqual(['11111111111', '22222222222']);
  });

  it('parses description chapters cleanly into contiguous ranges', () => {
    const desc = `
      00:00 Intro
      08:30 - Core Architecture
      (1:02:00) Deployment
    `;
    const chapters = parseChaptersFromDescription(desc, 4200);
    expect(chapters).toHaveLength(3);
    expect(chapters[0].startSec).toBe(0);
    expect(chapters[0].endSec).toBe(510);
    expect(chapters[1].title).toBe('Core Architecture');
    expect(chapters[2].startSec).toBe(3720);
    expect(chapters[2].endSec).toBe(4200);
  });

  it('parses real-world YouTube description formats with bullets, emojis, ranges, numbering, and noise', () => {
    const messyDesc = `
      Subscribe here: https://www.youtube.com/@example
      Join live Q&A at 10:00 am IST every Sunday!
      ⏱️ 00:00 - 05:30 Welcome & Setup
      • 05:30 -> Variables & Types
      1. 12:40 JavaScript Functions
      Chapter 2: 30:15 Arrays & Map/Filter
      Project Build 1:02:10
      Final Wrap-up - 1:15:00 to 1:20:00
    `;
    const chapters = parseChaptersFromDescription(messyDesc, 4800, { minChapters: 2 });
    expect(chapters.map((c) => c.startSec)).toEqual([0, 330, 760, 1815, 3730, 4500]);
    expect(chapters[0].title).toBe('Welcome & Setup');
    expect(chapters[1].title).toBe('Variables & Types');
    expect(chapters[2].title).toBe('JavaScript Functions');
    expect(chapters[3].title).toBe('Arrays & Map/Filter');
    expect(chapters[4].title).toBe('Project Build');
    expect(chapters[5].title).toBe('Final Wrap-up');
    expect(chapters.every((c) => c.source === 'creator' && !c.isAutoChunk)).toBe(true);
  });

  it('parses collapsed single-line timestamps and ignores single stray clock times with minChapters', () => {
    const collapsed = '00:00 Intro 05:30 Setup 12:40 Functions 24:00 Wrap Up';
    const chapters = parseChaptersFromDescription(collapsed, 1800);
    expect(chapters).toHaveLength(4);
    expect(chapters[2].startSec).toBe(760);
    expect(chapters[2].title).toBe('Functions');

    const stray = 'Live stream starts at 10:00 am sharp!';
    expect(parseChaptersFromDescription(stray, 1800, { minChapters: 2 })).toHaveLength(0);
    expect(parseChaptersFromDescription(stray, 1800)).toHaveLength(0);
  });

  it('auto-chunks long videos into bite-sized segments', () => {
    const chunks = buildAutoChunks(3600, 12);
    expect(chunks.length).toBe(5);
    expect(chunks[0].startSec).toBe(0);
    expect(chunks[chunks.length - 1].endSec).toBe(3600);
    expect(chunks.every((c) => c.isAutoChunk)).toBe(true);
  });

  it('parses ISO and colon timestamps', () => {
    expect(parseIsoDuration('PT1H12M30S')).toBe(4350);
    expect(parseTimestampToSec('1:05:10')).toBe(3910);
    expect(parseTimestampToSec('12:34')).toBe(754);
  });
});

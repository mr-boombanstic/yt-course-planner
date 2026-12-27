import { describe, expect, it } from 'vitest';
import { parseTranscriptText, segmentTranscriptToTopics } from '../lib/transcript';

describe('Pure-code Transcript Analysis & Topic Segmentation', () => {
  it('parses YouTube 2-line Show Transcript copy-paste format', () => {
    const raw = `
0:00
Today we are learning JavaScript functions and parameters.
0:30
A function takes inputs and returns an output value.
1:00
Next let's talk about array map and filter methods.
    `.trim();
    const cues = parseTranscriptText(raw);
    expect(cues).toHaveLength(3);
    expect(cues[0].startSec).toBe(0);
    expect(cues[2].startSec).toBe(60);
    expect(cues[2].text).toContain('array map');
  });

  it('parses SRT/VTT timestamp ranges cleanly', () => {
    const srt = `
1
00:00:00,000 --> 00:00:10,000
Intro to React components and JSX.

2
00:00:10,500 --> 00:00:22,000
Components return UI elements.
    `.trim();
    const cues = parseTranscriptText(srt);
    expect(cues).toHaveLength(2);
    expect(cues[1].startSec).toBe(10);
    expect(cues[1].endSec).toBe(22);
  });

  it('parses YouTube Studio SBV caption files cleanly', () => {
    const sbv = `
0:00:00.000,0:00:05.500
Intro to JavaScript closures.

0:01:02.250,0:01:08.000
Closures capture lexical scope.
    `.trim();
    const cues = parseTranscriptText(sbv);
    expect(cues).toHaveLength(2);
    expect(cues[0].startSec).toBe(0);
    expect(cues[1].startSec).toBe(62);
    expect(cues[1].text).toContain('lexical scope');
  });

  it('detects topic shift between JavaScript functions (0-18m) and Arrays (18m+)', () => {
    // Construct realistic 30-minute transcript with strong topic shift around 18:00 (1080s)
    const lines: string[] = [];
    for (let min = 0; min < 18; min++) {
      const m = String(min).padStart(2, '0');
      lines.push(
        `${m}:00 JavaScript functions accept parameters and return values using function declaration syntax and closure scope.`
      );
      lines.push(
        `${m}:30 Arrow functions simplify callback return behavior inside reusable helper functions with parameters.`
      );
    }
    for (let min = 18; min < 30; min++) {
      const m = String(min).padStart(2, '0');
      const lead = min === 18 ? "Now let's move on to " : '';
      lines.push(
        `${m}:00 ${lead}array transformation pipelines using map filter reduce methods to iterate list collections.`
      );
      lines.push(
        `${m}:30 Immutable array slicing sorting spread operator patterns avoid mutating original list arrays.`
      );
    }

    const result = segmentTranscriptToTopics(lines.join('\n'), {
      totalDurationSec: 1800,
      minTopicMinutes: 4,
      maxTopicMinutes: 24,
      sensitivity: 0.55,
    });

    expect(result.cueCount).toBe(60);
    expect(result.chapters.length).toBeGreaterThanOrEqual(2);
    expect(result.chapters.every((c) => c.source === 'transcript')).toBe(true);

    // One boundary should land right near 18:00 (1080s), NOT arbitrarily at 11:15 (675s)
    const near18 = result.chapters.find((c) => Math.abs(c.startSec - 1080) <= 150);
    expect(near18).toBeDefined();
    expect(near18!.title.toLowerCase()).toMatch(/array|map|filter|list|reduce/);
  });

  it('respects maxTopicMinutes by splitting excessively long sections cleanly', () => {
    const lines: string[] = [];
    for (let min = 0; min < 40; min++) {
      const m = String(min).padStart(2, '0');
      lines.push(`${m}:00 Database indexing query optimizer planner execution btree scan.`);
    }
    const result = segmentTranscriptToTopics(lines.join('\n'), {
      totalDurationSec: 2400,
      minTopicMinutes: 5,
      maxTopicMinutes: 18,
      sensitivity: 0.2,
    });
    expect(result.chapters.length).toBeGreaterThanOrEqual(2);
  });
});

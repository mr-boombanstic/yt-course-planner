import { describe, expect, it } from 'vitest';
import {
  mergeChapterWithNext,
  splitChapterAt,
  updateChapterBoundary,
} from '../lib/chapters';
import { Chapter } from '../types/models';

const baseChapters: Chapter[] = [
  { id: 'c1', title: 'Intro', startSec: 0, endSec: 600, completed: false, source: 'auto', isAutoChunk: true },
  { id: 'c2', title: 'Functions', startSec: 600, endSec: 1200, completed: false, source: 'auto', isAutoChunk: true },
  { id: 'c3', title: 'Arrays', startSec: 1200, endSec: 1800, completed: false, source: 'auto', isAutoChunk: true },
];

describe('Manual Chapter Split, Merge & Boundary Editing', () => {
  it('splits a chapter cleanly at the given timestamp', () => {
    const out = splitChapterAt(baseChapters, 900, 1800);
    expect(out).toHaveLength(4);
    expect(out[1].title).toBe('Functions (Part 1)');
    expect(out[1].endSec).toBe(900);
    expect(out[2].title).toBe('Functions (Part 2)');
    expect(out[2].startSec).toBe(900);
    expect(out[2].source).toBe('manual');
  });

  it('merges a chapter with the next chapter seamlessly', () => {
    const split = splitChapterAt(baseChapters, 900, 1800);
    const merged = mergeChapterWithNext(split, split[1].id);
    expect(merged).toHaveLength(3);
    expect(merged[1].title).toBe('Functions');
    expect(merged[1].startSec).toBe(600);
    expect(merged[1].endSec).toBe(1200);
    expect(merged[1].source).toBe('manual');
  });

  it('shifts adjacent chapter boundary cleanly when editing endSec', () => {
    const out = updateChapterBoundary(baseChapters, 'c2', { title: 'JS Functions', endSec: 1380 }, 1800);
    expect(out[1].title).toBe('JS Functions');
    expect(out[1].endSec).toBe(1380);
    expect(out[2].startSec).toBe(1380);
  });
});

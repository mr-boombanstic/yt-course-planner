import { describe, expect, it } from 'vitest';
import { groupDraftsByModule, splitDraftsIntoModules } from '../lib/courseDrafts';

describe('courseDrafts helpers', () => {
  it('splits 50 selected videos into 5 modules of 10', () => {
    const drafts = Array.from({ length: 50 }, (_, i) => ({
      key: `v${i + 1}`,
      selected: true,
      moduleKey: 'm1',
    }));

    const result = splitDraftsIntoModules(drafts, 10, (i) => `m-${i + 1}`);
    expect(result.modules).toHaveLength(5);
    expect(result.modules.map((m) => m.title)).toEqual([
      'Module 1',
      'Module 2',
      'Module 3',
      'Module 4',
      'Module 5',
    ]);

    const grouped = groupDraftsByModule(result.drafts, result.modules);
    expect(grouped.map((g) => g.videos.length)).toEqual([10, 10, 10, 10, 10]);
  });

  it('skips unselected videos when grouping and splitting', () => {
    const drafts = [
      { key: 'v1', selected: true, moduleKey: 'm1' },
      { key: 'v2', selected: false, moduleKey: 'm1' },
      { key: 'v3', selected: true, moduleKey: 'm1' },
      { key: 'v4', selected: true, moduleKey: 'm1' },
    ];

    const split = splitDraftsIntoModules(drafts, 2, (i) => `mod-${i + 1}`);
    expect(split.modules).toHaveLength(2);

    const grouped = groupDraftsByModule(split.drafts, split.modules);
    expect(grouped[0].videos.map((v) => v.key)).toEqual(['v1', 'v3']);
    expect(grouped[1].videos.map((v) => v.key)).toEqual(['v4']);
  });

  it('falls back to first module when a draft references a deleted module', () => {
    const modules = [
      { key: 'm1', title: 'Basics' },
      { key: 'm2', title: 'Advanced' },
    ];
    const drafts = [
      { key: 'v1', selected: true, moduleKey: 'deleted-mod' },
      { key: 'v2', selected: true, moduleKey: 'm2' },
    ];

    const grouped = groupDraftsByModule(drafts, modules);
    expect(grouped[0].videos.map((v) => v.key)).toEqual(['v1']);
    expect(grouped[1].videos.map((v) => v.key)).toEqual(['v2']);
  });
});

export interface DraftModule {
  key: string;
  title: string;
}

export interface AssignableDraft {
  key: string;
  selected: boolean;
  moduleKey: string;
}

/**
 * Splits videos evenly into newly named modules (e.g. 50 videos at 10/module -> Module 1..5).
 * Only splits currently selected videos so excluded videos are left out cleanly.
 */
export function splitDraftsIntoModules<T extends AssignableDraft>(
  drafts: T[],
  perModule: number,
  makeKey: (index: number) => string = (i) => `mod-split-${i + 1}`
): { modules: DraftModule[]; drafts: T[] } {
  const size = Math.max(1, Math.floor(perModule) || 1);
  const included = drafts.filter((d) => d.selected);
  if (included.length === 0) {
    return {
      modules: [{ key: makeKey(0), title: 'Module 1' }],
      drafts: drafts.map((d) => ({ ...d, moduleKey: makeKey(0) })),
    };
  }

  const moduleCount = Math.ceil(included.length / size);
  const modules: DraftModule[] = Array.from({ length: moduleCount }, (_, i) => ({
    key: makeKey(i),
    title: `Module ${i + 1}`,
  }));

  let seen = 0;
  const nextDrafts = drafts.map((d) => {
    if (!d.selected) return d;
    const modIndex = Math.floor(seen / size);
    seen++;
    return { ...d, moduleKey: modules[modIndex].key };
  });

  return { modules, drafts: nextDrafts };
}

/**
 * Groups selected drafts into their assigned modules in order, falling back to the first module
 * if a video's moduleKey no longer exists.
 */
export function groupDraftsByModule<T extends AssignableDraft>(
  drafts: T[],
  modules: DraftModule[]
): Array<{ title: string; videos: T[] }> {
  const safeModules: DraftModule[] =
    modules.length > 0 ? modules : [{ key: 'mod-default', title: 'Module 1 — Core Lessons' }];
  const validKeys = new Set(safeModules.map((m) => m.key));
  const fallbackKey = safeModules[0].key;

  const grouped = new Map<string, T[]>();
  safeModules.forEach((m) => grouped.set(m.key, []));

  for (const d of drafts) {
    if (!d.selected) continue;
    const targetKey = validKeys.has(d.moduleKey) ? d.moduleKey : fallbackKey;
    grouped.get(targetKey)!.push(d);
  }

  return safeModules.map((m) => ({
    title: m.title.trim() || 'Untitled Module',
    videos: grouped.get(m.key) ?? [],
  }));
}

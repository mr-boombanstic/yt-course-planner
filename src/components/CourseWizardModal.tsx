import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Loader2, Plus, Scissors, Sparkles, Trash2, X } from 'lucide-react';
import { ChapterMode, ChapterSourceEditor } from './ChapterSourceEditor';
import { getChapterSourceBadge } from '../lib/chapters';
import { DraftModule, groupDraftsByModule, splitDraftsIntoModules } from '../lib/courseDrafts';
import { formatDuration, formatTimestamp, parseTimestampToSec } from '../lib/format';
import { segmentTranscriptToTopics } from '../lib/transcript';
import {
  fetchYouTubeIntel,
  formatChaptersAsDescriptionText,
  getActivePlatformLabel,
} from '../lib/transcriptFetcher';
import {
  buildAutoChunks,
  extractYouTubeUrlsFromText,
  fetchOEmbedMetadata,
  fetchPlaylistVideosViaApi,
  fetchVideosViaApi,
  getYouTubeThumbnail,
  parseChaptersFromDescription,
} from '../lib/youtube';
import { useApp } from '../state/AppContext';
import { COURSE_ACCENTS, Chapter, Priority } from '../types/models';

interface DraftVideo {
  key: string;
  youtubeId: string;
  url: string;
  title: string;
  channelTitle?: string;
  thumbnailUrl?: string;
  durationSec: number;
  startSec: number;
  chapters: Chapter[];
  rawChapterText: string;
  selected: boolean;
  moduleKey: string;
}

const DEFAULT_MOD_KEY = 'mod-1';

export const CourseWizardModal: React.FC = () => {
  const { courseWizardOpen, setCourseWizardOpen, createCourse, navigate, settings, toast } = useApp();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [accentColor, setAccentColor] = useState(COURSE_ACCENTS[0]);
  const [targetDeadline, setTargetDeadline] = useState('');
  const [moduleTitle, setModuleTitle] = useState('Module 1 — Core Lessons');
  const [draftModules, setDraftModules] = useState<DraftModule[]>([
    { key: DEFAULT_MOD_KEY, title: 'Module 1 — Core Lessons' },
  ]);
  const [newDraftModTitle, setNewDraftModTitle] = useState('');
  const [splitSize, setSplitSize] = useState(10);
  const [draftFilter, setDraftFilter] = useState('');
  const [bulkModuleKey, setBulkModuleKey] = useState(DEFAULT_MOD_KEY);

  const [pasteInput, setPasteInput] = useState('');
  const [rawChapters, setRawChapters] = useState('');
  const [transcriptText, setTranscriptText] = useState('');
  const [chapterMode, setChapterMode] = useState<ChapterMode>('description');
  const [sensitivity, setSensitivity] = useState(0.5);
  const [defaultDurationMin, setDefaultDurationMin] = useState(45);
  const [drafts, setDrafts] = useState<DraftVideo[]>([]);
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [fetchingSource, setFetchingSource] = useState<'description' | 'transcript' | null>(null);
  const [creating, setCreating] = useState(false);

  if (!courseWizardOpen) return null;

  const resetAndClose = () => {
    setStep(1);
    setTitle('');
    setDescription('');
    setTagsInput('');
    setPriority('medium');
    setTargetDeadline('');
    setModuleTitle('Module 1 — Core Lessons');
    setDraftModules([{ key: DEFAULT_MOD_KEY, title: 'Module 1 — Core Lessons' }]);
    setNewDraftModTitle('');
    setSplitSize(10);
    setDraftFilter('');
    setBulkModuleKey(DEFAULT_MOD_KEY);
    setPasteInput('');
    setRawChapters('');
    setTranscriptText('');
    setChapterMode('description');
    setSensitivity(0.5);
    setDrafts([]);
    setFetchingSource(null);
    setCourseWizardOpen(false);
  };

  const handleFetchFromWizardUrl = async (focus: 'description' | 'transcript') => {
    const links = extractYouTubeUrlsFromText(pasteInput).filter((l) => Boolean(l.youtubeId));
    if (links.length === 0) {
      toast('Paste a YouTube video URL in the box above first.', 'error');
      return;
    }
    const vid = links[0].youtubeId!;
    setFetchingSource(focus);
    try {
      const canUseIntel =
        getActivePlatformLabel() !== 'web' || Boolean(settings.transcriptHelperUrl.trim());

      if (canUseIntel) {
        try {
          const intel = await fetchYouTubeIntel(vid, {
            helperUrl: settings.transcriptHelperUrl,
          });
          if (intel.durationSec && intel.durationSec > 0) {
            setDefaultDurationMin(Math.max(1, Math.round(intel.durationSec / 60)));
          }
          if (focus === 'description') {
            if (intel.chapters.length > 0) {
              setRawChapters(formatChaptersAsDescriptionText(intel.chapters));
              setChapterMode('description');
              toast(`Fetched ${intel.chapters.length} creator chapters via ${intel.source}`, 'success');
            } else if (intel.description) {
              const parsed = parseChaptersFromDescription(intel.description, intel.durationSec, {
                minChapters: 2,
              });
              if (parsed.length > 0) {
                setRawChapters(parsed.map((c) => `${formatTimestamp(c.startSec)} ${c.title}`).join('\n'));
                toast(`Extracted ${parsed.length} timestamps from description via ${intel.source}`, 'success');
              } else {
                setRawChapters(intel.description);
                toast('Fetched description (no chapter timestamps found). Try Transcript mode!', 'info');
              }
              setChapterMode('description');
            } else {
              toast('No description returned for this video.', 'info');
            }
          } else {
            if (intel.transcript?.trim()) {
              setTranscriptText(intel.transcript);
              setChapterMode('transcript');
              toast(`Fetched transcript via ${intel.source}`, 'success');
            } else {
              toast(intel.warning || 'No public captions/transcript found for this video.', 'info');
            }
          }
          return;
        } catch (err) {
          toast(err instanceof Error ? err.message : 'Auto-fetch failed — trying fallback.', 'info');
        }
      }

      if (focus === 'description' && settings.youtubeApiKey.trim()) {
        const items = await fetchVideosViaApi([vid], settings.youtubeApiKey, settings.autoChunkMinutes);
        const item = items[0];
        if (item) {
          setDefaultDurationMin(Math.max(1, Math.round(item.durationSec / 60)));
          if (item.chapters.some((c) => !c.isAutoChunk)) {
            setRawChapters(item.chapters.map((c) => `${formatTimestamp(c.startSec)} ${c.title}`).join('\n'));
            toast('Fetched description chapters via YouTube API', 'success');
          } else if (item.description) {
            setRawChapters(item.description);
            toast('Fetched full description via YouTube API (no timestamps detected)', 'info');
          }
          setChapterMode('description');
          return;
        }
      }

      toast(
        focus === 'transcript'
          ? 'On the Web, upload a transcript file, paste it, or configure the local yt-dlp helper in Settings.'
          : 'On the Web, paste the description manually, add a YouTube API key in Settings, or configure the local yt-dlp helper.',
        'info'
      );
    } finally {
      setFetchingSource(null);
    }
  };

  const handleParseVideos = async () => {
    const links = extractYouTubeUrlsFromText(pasteInput);
    if (links.length === 0) {
      toast('Paste at least one valid YouTube video or playlist URL.', 'error');
      return;
    }

    setLoadingMeta(true);
    try {
      const apiKey = settings.youtubeApiKey.trim();
      const collected: DraftVideo[] = [];

      // Playlist support when API key is configured
      const playlistLinks = links.filter((l) => l.playlistId && !l.youtubeId);
      const videoLinks = links.filter((l) => Boolean(l.youtubeId));

      if (playlistLinks.length > 0) {
        if (!apiKey) {
          toast('Playlist auto-import needs an optional YouTube API key in Settings. Paste individual video URLs for zero-key mode.', 'info');
        } else {
          for (const pl of playlistLinks) {
            const items = await fetchPlaylistVideosViaApi(pl.playlistId!, apiKey, settings.autoChunkMinutes);
            items.forEach((meta, idx) => {
              collected.push({
                key: `${meta.youtubeId}-${idx}-${Date.now()}`,
                youtubeId: meta.youtubeId,
                url: `https://www.youtube.com/watch?v=${meta.youtubeId}`,
                title: meta.title,
                channelTitle: meta.channelTitle,
                thumbnailUrl: meta.thumbnailUrl,
                durationSec: meta.durationSec,
                startSec: 0,
                chapters: meta.chapters,
                rawChapterText: '',
                selected: true,
                moduleKey: draftModules[0]?.key || DEFAULT_MOD_KEY,
              });
            });
          }
        }
      }

      if (videoLinks.length > 0) {
        const ids = videoLinks.map((l) => l.youtubeId!);
        let apiMetaMap = new Map<string, Awaited<ReturnType<typeof fetchVideosViaApi>>[number]>();
        if (apiKey) {
          try {
            const apiResults = await fetchVideosViaApi(ids, apiKey, settings.autoChunkMinutes);
            apiMetaMap = new Map(apiResults.map((r) => [r.youtubeId, r]));
          } catch (err) {
            toast(err instanceof Error ? err.message : 'YouTube API fetch failed; falling back to local mode.', 'error');
          }
        }

        const canUseIntel =
          getActivePlatformLabel() !== 'web' || Boolean(settings.transcriptHelperUrl.trim());

        for (let i = 0; i < videoLinks.length; i++) {
          const link = videoLinks[i];
          const vid = link.youtubeId!;
          const apiMeta = apiMetaMap.get(vid);
          let resolvedTitle = apiMeta?.title ?? '';
          let resolvedChannel = apiMeta?.channelTitle;
          let intelChapters: Chapter[] = [];
          let intelTranscript = '';
          let intelDescription = '';
          let intelDurationSec: number | undefined;
          let intelRawText = '';

          if (canUseIntel && chapterMode !== 'auto') {
            try {
              const intel = await fetchYouTubeIntel(vid, {
                helperUrl: settings.transcriptHelperUrl,
              });
              if (!resolvedTitle && intel.title) resolvedTitle = intel.title;
              if (!resolvedChannel && intel.channelTitle) resolvedChannel = intel.channelTitle;
              if (intel.durationSec && intel.durationSec > 0) intelDurationSec = intel.durationSec;
              if (intel.description) intelDescription = intel.description;
              if (intel.transcript?.trim()) intelTranscript = intel.transcript;

              if (intel.chapters.length > 0) {
                intelRawText = formatChaptersAsDescriptionText(intel.chapters);
                intelChapters = parseChaptersFromDescription(intelRawText, intelDurationSec);
              } else if (intelDescription) {
                const descParsed = parseChaptersFromDescription(intelDescription, intelDurationSec, {
                  minChapters: 2,
                });
                if (descParsed.length > 0) {
                  intelChapters = descParsed;
                  intelRawText = intelDescription;
                }
              }
            } catch {
              // Silent fallback to API/oEmbed/local paste below
            }
          }

          if (!resolvedTitle) {
            const oembed = await fetchOEmbedMetadata(vid);
            if (oembed?.title) resolvedTitle = oembed.title;
            if (oembed?.channelTitle) resolvedChannel = oembed.channelTitle;
          }

          let durationSec = apiMeta?.durationSec ?? intelDurationSec ?? Math.max(5, defaultDurationMin) * 60;
          let pastedParsed: Chapter[] = [];
          let usedDescriptionText = '';

          if (videoLinks.length === 1 && chapterMode === 'transcript' && transcriptText.trim()) {
            const analysis = segmentTranscriptToTopics(transcriptText, {
              totalDurationSec: durationSec,
              sensitivity,
            });
            pastedParsed = analysis.chapters;
            if (analysis.detectedDurationSec > durationSec) {
              durationSec = analysis.detectedDurationSec;
            }
          } else if (videoLinks.length === 1 && chapterMode === 'description' && rawChapters.trim()) {
            pastedParsed = parseChaptersFromDescription(rawChapters, durationSec);
            if (pastedParsed.length > 0) usedDescriptionText = rawChapters;
          } else if (videoLinks.length === 1 && chapterMode !== 'auto') {
            // Also detect description timestamps if user pasted the URL + description together into #wiz-urls
            const inlineDescChapters = parseChaptersFromDescription(pasteInput, durationSec, { minChapters: 2 });
            if (inlineDescChapters.length > 0) {
              pastedParsed = inlineDescChapters;
              usedDescriptionText = pasteInput;
            }
          }

          let autoTranscriptChapters: Chapter[] = [];
          if (
            pastedParsed.length === 0 &&
            intelChapters.length === 0 &&
            intelTranscript &&
            chapterMode !== 'auto'
          ) {
            const analysis = segmentTranscriptToTopics(intelTranscript, {
              totalDurationSec: durationSec,
              sensitivity,
            });
            autoTranscriptChapters = analysis.chapters;
            if (analysis.detectedDurationSec > durationSec) {
              durationSec = analysis.detectedDurationSec;
            }
          }

          // If creator timestamps extend past the default/entered duration, grow duration to fit
          const chosenParsed =
            pastedParsed.length > 0
              ? pastedParsed
              : intelChapters.length > 0
                ? intelChapters
                : autoTranscriptChapters;
          if (chosenParsed.length > 0) {
            const lastEnd = chosenParsed[chosenParsed.length - 1].endSec;
            if (lastEnd > durationSec) {
              durationSec = lastEnd;
            }
          }

          if (videoLinks.length === 1 && chapterMode === 'description' && rawChapters.trim() && pastedParsed.length === 0) {
            toast('No timestamps recognized in the description box — using best available fallback.', 'info');
          }

          const chapters =
            pastedParsed.length > 0
              ? pastedParsed
              : intelChapters.length > 0 && chapterMode !== 'auto'
                ? intelChapters
                : autoTranscriptChapters.length > 0 && chapterMode !== 'auto'
                  ? autoTranscriptChapters
                  : apiMeta?.chapters?.length && chapterMode !== 'auto'
                    ? apiMeta.chapters
                    : buildAutoChunks(durationSec, settings.autoChunkMinutes);

          collected.push({
            key: `${vid}-${i}-${Date.now()}`,
            youtubeId: vid,
            url: link.url,
            title: resolvedTitle || `YouTube Lesson ${drafts.length + i + 1}`,
            channelTitle: resolvedChannel,
            thumbnailUrl: apiMeta?.thumbnailUrl ?? getYouTubeThumbnail(vid),
            durationSec,
            startSec: link.startSec,
            chapters,
            rawChapterText: usedDescriptionText || (intelChapters.length > 0 ? intelRawText : ''),
            selected: true,
            moduleKey: draftModules[0]?.key || DEFAULT_MOD_KEY,
          });
        }
      }

      if (collected.length > 0) {
        setDrafts((prev) => [...prev, ...collected]);
        setPasteInput('');
        setRawChapters('');
        setTranscriptText('');
        toast(`Added ${collected.length} video(s) ready to review`, 'success');
        setStep(3);
      }
    } finally {
      setLoadingMeta(false);
    }
  };

  const updateDraft = (key: string, patch: Partial<DraftVideo>) => {
    setDrafts((prev) => prev.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  };

  const updateDraftDuration = (key: string, durationText: string) => {
    const parsed = parseTimestampToSec(durationText);
    const durationSec = parsed && parsed >= 60 ? parsed : Math.max(1, Number(durationText) || 30) * 60;
    setDrafts((prev) =>
      prev.map((d) => {
        if (d.key !== key) return d;
        // Preserve creator/transcript/manual chapters — only regenerate equal auto-chunks!
        if (d.rawChapterText.trim()) {
          const reparsed = parseChaptersFromDescription(d.rawChapterText, durationSec);
          if (reparsed.length > 0) {
            return { ...d, durationSec: Math.max(durationSec, reparsed[reparsed.length - 1].endSec), chapters: reparsed };
          }
        }
        const hasRealChapters = d.chapters.some((c) => !c.isAutoChunk);
        if (hasRealChapters) {
          const nextChapters = d.chapters.map((c, idx) =>
            idx === d.chapters.length - 1 && durationSec > c.startSec
              ? { ...c, endSec: durationSec }
              : c
          );
          return { ...d, durationSec, chapters: nextChapters };
        }
        return { ...d, durationSec, chapters: buildAutoChunks(durationSec, settings.autoChunkMinutes) };
      })
    );
  };

  const handleAddDraftModule = () => {
    const trimmed = newDraftModTitle.trim() || `Module ${draftModules.length + 1}`;
    const nextKey = `mod-${Date.now()}-${draftModules.length + 1}`;
    setDraftModules((prev) => [...prev, { key: nextKey, title: trimmed }]);
    setBulkModuleKey(nextKey);
    setNewDraftModTitle('');
  };

  const handleRenameDraftModule = (key: string, nextTitle: string) => {
    setDraftModules((prev) => prev.map((m) => (m.key === key ? { ...m, title: nextTitle } : m)));
    if (draftModules[0]?.key === key) {
      setModuleTitle(nextTitle);
    }
  };

  const handleDeleteDraftModule = (key: string) => {
    if (draftModules.length <= 1) return;
    const remaining = draftModules.filter((m) => m.key !== key);
    const fallbackKey = remaining[0].key;
    setDraftModules(remaining);
    setDrafts((prev) => prev.map((d) => (d.moduleKey === key ? { ...d, moduleKey: fallbackKey } : d)));
    if (bulkModuleKey === key) setBulkModuleKey(fallbackKey);
  };

  const handleAutoSplitModules = () => {
    const size = Math.max(1, Math.floor(splitSize) || 10);
    const result = splitDraftsIntoModules(drafts, size, (idx) => `mod-split-${Date.now()}-${idx + 1}`);
    setDraftModules(result.modules);
    setDrafts(result.drafts);
    setBulkModuleKey(result.modules[0]?.key || DEFAULT_MOD_KEY);
    toast(`Split ${drafts.filter((d) => d.selected).length} video(s) into ${result.modules.length} module(s)`, 'success');
  };

  const handleFinish = async () => {
    if (!title.trim()) {
      setStep(1);
      toast('Please enter a course title.', 'error');
      return;
    }
    const groupedModules = groupDraftsByModule(drafts, draftModules).map((m) => ({
      title: m.title,
      videos: m.videos.map((d) => ({
        youtubeId: d.youtubeId,
        url: d.url,
        title: d.title,
        channelTitle: d.channelTitle,
        thumbnailUrl: d.thumbnailUrl,
        durationSec: d.durationSec,
        priority,
        chapters: d.chapters,
        lastPositionSec: d.startSec,
      })),
    }));

    setCreating(true);
    try {
      const course = await createCourse({
        title,
        description,
        tags: tagsInput
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        priority,
        accentColor,
        targetDeadline: targetDeadline || undefined,
        initialModules: groupedModules,
      });
      resetAndClose();
      navigate({ name: 'course-detail', courseId: course.id });
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={resetAndClose}>
      <div className="modal-panel wide" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="wizard-title">
        <div className="modal-header">
          <div>
            <h2 id="wizard-title">Create a StudyTube Course</h2>
            <p className="field-hint">Turn long YouTube videos into structured modules and bite-sized chunks.</p>
          </div>
          <button className="btn-icon" onClick={resetAndClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="wizard-steps">
            <div className={`wizard-step ${step === 1 ? 'active' : step > 1 ? 'done' : ''}`}>
              <span>1.</span> Course Details
            </div>
            <div className={`wizard-step ${step === 2 ? 'active' : step > 2 ? 'done' : ''}`}>
              <span>2.</span> Add Videos
            </div>
            <div className={`wizard-step ${step === 3 ? 'active' : ''}`}>
              <span>3.</span> Review Chunks ({drafts.length})
            </div>
          </div>

          {step === 1 && (
            <div className="stack-md">
              <div className="field">
                <label className="field-label" htmlFor="wiz-course-title">
                  Course title *
                </label>
                <input
                  id="wiz-course-title"
                  className="input"
                  placeholder="e.g., Full-Stack React & TypeScript Mastery"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  autoFocus
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="wiz-course-desc">
                  Goal or description
                </label>
                <textarea
                  id="wiz-course-desc"
                  className="textarea"
                  placeholder="Why are you taking this course? What project or outcome are you aiming for?"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  style={{ minHeight: 88 }}
                />
              </div>

              <div className="field-row">
                <div className="field">
                  <label className="field-label" htmlFor="wiz-module-title">
                    First module name
                  </label>
                  <input
                    id="wiz-module-title"
                    className="input"
                    value={moduleTitle}
                    onChange={(e) => {
                      const val = e.target.value;
                      setModuleTitle(val);
                      setDraftModules((prev) =>
                        prev.map((m, idx) => (idx === 0 ? { ...m, title: val } : m))
                      );
                    }}
                  />
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="wiz-tags">
                    Tags (comma separated)
                  </label>
                  <input
                    id="wiz-tags"
                    className="input"
                    placeholder="react, frontend, interview"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                  />
                </div>
              </div>

              <div className="field-row">
                <div className="field">
                  <label className="field-label" htmlFor="wiz-priority">
                    Priority
                  </label>
                  <select
                    id="wiz-priority"
                    className="select"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as Priority)}
                  >
                    <option value="high">High priority</option>
                    <option value="medium">Medium priority</option>
                    <option value="low">Low priority</option>
                  </select>
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="wiz-deadline">
                    Target deadline (optional)
                  </label>
                  <input
                    id="wiz-deadline"
                    type="date"
                    className="input"
                    value={targetDeadline}
                    onChange={(e) => setTargetDeadline(e.target.value)}
                  />
                </div>
              </div>

              <div className="field">
                <span className="field-label">Accent color</span>
                <div className="swatch-row">
                  {COURSE_ACCENTS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={`swatch-btn ${accentColor === c ? 'active' : ''}`}
                      style={{ background: c }}
                      onClick={() => setAccentColor(c)}
                      aria-label={`Select color ${c}`}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="stack-md">
              <div className="field">
                <label className="field-label" htmlFor="wiz-urls">
                  Paste YouTube video URL(s){settings.youtubeApiKey ? ' or playlist URL' : ''}
                </label>
                <textarea
                  id="wiz-urls"
                  className="textarea mono"
                  placeholder={'https://www.youtube.com/watch?v=...\nhttps://youtu.be/...?t=12m30s\n\n(You can paste multiple links at once)'}
                  value={pasteInput}
                  onChange={(e) => setPasteInput(e.target.value)}
                />
                <span className="field-hint">
                  {settings.youtubeApiKey
                    ? 'YouTube API key detected — titles, durations, chapters & playlists will be fetched automatically.'
                    : 'Zero-key mode active: titles are looked up via oEmbed when online, and durations/chapters can be tuned next.'}
                </span>
              </div>

              <div className="field-row">
                <div className="field">
                  <label className="field-label" htmlFor="wiz-def-dur">
                    Default video length (minutes, if no API key)
                  </label>
                  <input
                    id="wiz-def-dur"
                    type="number"
                    min={5}
                    max={720}
                    className="input tabular"
                    value={defaultDurationMin}
                    onChange={(e) => setDefaultDurationMin(Number(e.target.value) || 45)}
                  />
                </div>
                <div className="field">
                  <span className="field-label">Auto-chunk fallback</span>
                  <div className="input" style={{ color: 'var(--text-secondary)' }}>
                    Split videos into ~{settings.autoChunkMinutes} min focus chunks
                  </div>
                </div>
              </div>

              <div className="field">
                <span className="field-label">Topic & Chapter Detection (for single video, or auto-fallback)</span>
                <ChapterSourceEditor
                  durationSec={Math.max(5, defaultDurationMin) * 60}
                  autoChunkMinutes={settings.autoChunkMinutes}
                  descriptionText={rawChapters}
                  onDescriptionTextChange={setRawChapters}
                  transcriptText={transcriptText}
                  onTranscriptTextChange={setTranscriptText}
                  mode={chapterMode}
                  onModeChange={setChapterMode}
                  sensitivity={sensitivity}
                  onSensitivityChange={setSensitivity}
                  onFetchDescription={() => handleFetchFromWizardUrl('description')}
                  onFetchTranscript={() => handleFetchFromWizardUrl('transcript')}
                  fetchingSource={fetchingSource}
                  fetchDisabled={!pasteInput.trim()}
                  onTranscriptFileLoaded={({ filename, format, cueCount }) =>
                    toast(
                      cueCount > 0
                        ? `Loaded ${filename} (${format}, ${cueCount} cues)`
                        : `Loaded ${filename} (${format}) — no timestamps detected`,
                      cueCount > 0 ? 'success' : 'info'
                    )
                  }
                />
              </div>

              <div className="flex-row flex-wrap">
                <button
                  id="wiz-parse-videos-btn"
                  type="button"
                  className="btn btn-primary"
                  style={{ flex: '1 1 180px' }}
                  onClick={handleParseVideos}
                  disabled={loadingMeta || !pasteInput.trim()}
                >
                  {loadingMeta ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />}
                  {loadingMeta ? 'Parsing videos...' : 'Parse & Generate Chunks'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ flex: '1 1 160px' }}
                  onClick={() => setStep(3)}
                >
                  Skip for now (add later)
                </button>
              </div>
            </div>
          )}

          {step === 3 && (() => {
            const q = draftFilter.trim().toLowerCase();
            const filteredDrafts = q
              ? drafts.filter((d) => d.title.toLowerCase().includes(q) || d.youtubeId.toLowerCase().includes(q))
              : drafts;
            const selectedCount = drafts.filter((d) => d.selected).length;
            const unselectedCount = drafts.length - selectedCount;

            return (
              <div className="stack-md">
                {drafts.length === 0 ? (
                  <div className="empty-inline">
                    <p>No videos queued yet. You can create an empty course now and add videos anytime, or go back to paste links.</p>
                    <button className="btn btn-secondary btn-sm" onClick={() => setStep(2)}>
                      Back to add videos
                    </button>
                  </div>
                ) : (
                  <>
                    {/* Modules & Auto-Split Organizer */}
                    <div className="surface surface-tight stack-sm">
                      <div className="flex-between flex-wrap" style={{ gap: 8 }}>
                        <span className="field-label" style={{ margin: 0 }}>
                          Modules ({draftModules.length}) • {selectedCount}/{drafts.length} videos selected
                        </span>
                        <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                          <span className="field-hint">Auto-split every</span>
                          <input
                            type="number"
                            min={1}
                            max={200}
                            className="input tabular"
                            aria-label="Videos per module"
                            value={splitSize}
                            onChange={(e) => setSplitSize(Math.max(1, Number(e.target.value) || 10))}
                            style={{ width: 62, padding: '4px 8px', fontSize: 12.5 }}
                          />
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={handleAutoSplitModules}
                            disabled={selectedCount === 0}
                          >
                            <Scissors size={13} /> Split
                          </button>
                        </div>
                      </div>

                      <div className="stack-sm" style={{ gap: 6 }}>
                        {draftModules.map((m) => {
                          const count = drafts.filter((d) => d.selected && d.moduleKey === m.key).length;
                          return (
                            <div key={m.key} className="flex-row" style={{ gap: 6 }}>
                              <input
                                className="input"
                                value={m.title}
                                aria-label="Module name"
                                onChange={(e) => handleRenameDraftModule(m.key, e.target.value)}
                                style={{ flex: 1, minWidth: 0, padding: '6px 10px', fontSize: 13 }}
                              />
                              <span className="chip tabular" style={{ flexShrink: 0 }}>{count} vid</span>
                              {draftModules.length > 1 && (
                                <button
                                  type="button"
                                  className="btn-icon"
                                  title="Delete module (moves its videos to Module 1)"
                                  aria-label={`Delete ${m.title}`}
                                  onClick={() => handleDeleteDraftModule(m.key)}
                                >
                                  <Trash2 size={14} />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                        <input
                          className="input"
                          placeholder="New module name (e.g., Module 2 — Hooks)"
                          value={newDraftModTitle}
                          onChange={(e) => setNewDraftModTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddDraftModule();
                            }
                          }}
                          style={{ flex: '1 1 180px', minWidth: 0, padding: '6px 10px', fontSize: 13 }}
                        />
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={handleAddDraftModule}
                        >
                          <Plus size={14} /> Add module
                        </button>
                      </div>
                    </div>

                    {/* Filter, Bulk Select/Remove, and Bulk Module Assign */}
                    <div className="surface surface-tight stack-sm">
                      <div className="flex-row flex-wrap" style={{ gap: 8 }}>
                        <input
                          className="input"
                          placeholder="Filter videos by title..."
                          value={draftFilter}
                          onChange={(e) => setDraftFilter(e.target.value)}
                          style={{ flex: '1 1 180px', minWidth: 0, padding: '6px 10px', fontSize: 13 }}
                        />
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => {
                            const visibleKeys = new Set(filteredDrafts.map((d) => d.key));
                            setDrafts((prev) =>
                              prev.map((d) => (visibleKeys.has(d.key) ? { ...d, selected: true } : d))
                            );
                          }}
                        >
                          Select {q ? 'filtered' : 'all'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => {
                            const visibleKeys = new Set(filteredDrafts.map((d) => d.key));
                            setDrafts((prev) =>
                              prev.map((d) => (visibleKeys.has(d.key) ? { ...d, selected: false } : d))
                            );
                          }}
                        >
                          Uncheck {q ? 'filtered' : 'all'}
                        </button>
                        {unselectedCount > 0 && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setDrafts((prev) => prev.filter((d) => d.selected))}
                          >
                            <Trash2 size={13} /> Remove unchecked ({unselectedCount})
                          </button>
                        )}
                      </div>

                      {draftModules.length > 1 && selectedCount > 0 && (
                        <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                          <span className="field-hint">Move checked videos to:</span>
                          <select
                            className="select"
                            aria-label="Target module for checked videos"
                            value={bulkModuleKey}
                            onChange={(e) => setBulkModuleKey(e.target.value)}
                            style={{ width: 'auto', maxWidth: 200, padding: '5px 26px 5px 8px', fontSize: 12.5 }}
                          >
                            {draftModules.map((m) => (
                              <option key={m.key} value={m.key}>
                                {m.title}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              setDrafts((prev) =>
                                prev.map((d) =>
                                  d.selected ? { ...d, moduleKey: bulkModuleKey } : d
                                )
                              );
                              const target = draftModules.find((m) => m.key === bulkModuleKey);
                              toast(`Assigned ${selectedCount} checked video(s) to "${target?.title ?? 'module'}"`, 'success');
                            }}
                          >
                            Apply
                          </button>
                        </div>
                      )}
                    </div>

                    {filteredDrafts.map((d) => (
                      <div
                        key={d.key}
                        className="surface surface-tight stack-sm"
                        style={{ opacity: d.selected ? 1 : 0.55 }}
                      >
                        <div className="flex-between flex-wrap" style={{ gap: 8 }}>
                          <label className="flex-row" style={{ gap: 8, cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={d.selected}
                              onChange={(e) => updateDraft(d.key, { selected: e.target.checked })}
                              style={{ accentColor: 'var(--accent)', width: 16, height: 16 }}
                            />
                            <span className="chip chip-accent mono">{d.youtubeId}</span>
                            {!d.selected && <span className="chip">Skipped</span>}
                          </label>
                          <div className="flex-row" style={{ gap: 6 }}>
                            {draftModules.length > 1 && (
                              <select
                                className="select"
                                aria-label={`Module for ${d.title}`}
                                value={d.moduleKey}
                                onChange={(e) => updateDraft(d.key, { moduleKey: e.target.value })}
                                style={{ width: 'auto', maxWidth: 160, padding: '4px 24px 4px 8px', fontSize: 12 }}
                              >
                                {draftModules.map((m) => (
                                  <option key={m.key} value={m.key}>
                                    {m.title}
                                  </option>
                                ))}
                              </select>
                            )}
                            <button
                              type="button"
                              className="btn-icon"
                              onClick={() => setDrafts((prev) => prev.filter((x) => x.key !== d.key))}
                              aria-label="Remove video"
                              title="Remove video"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </div>
                        <div className="field-row">
                          <div className="field">
                            <label className="field-label">Video title</label>
                            <input
                              className="input"
                              value={d.title}
                              onChange={(e) => updateDraft(d.key, { title: e.target.value })}
                            />
                          </div>
                          <div className="field">
                            <label className="field-label">Duration (e.g. 45 or 1:12:00)</label>
                            <input
                              className="input mono"
                              defaultValue={`${Math.round(d.durationSec / 60)}`}
                              onBlur={(e) => updateDraftDuration(d.key, e.target.value)}
                            />
                          </div>
                        </div>
                        <div className="flex-row flex-wrap">
                          {d.chapters[0] && (() => {
                            const b = getChapterSourceBadge(d.chapters[0]);
                            return <span className={b.className}>{b.label}</span>;
                          })()}
                          <span className="chip chip-teal">
                            {d.chapters.length} {d.chapters.some((c) => !c.isAutoChunk) ? 'topic(s)' : 'auto-chunks'}
                          </span>
                          <span className="field-hint">
                            Total: {formatDuration(d.durationSec)}
                            {d.startSec > 0 ? ` • Resume at ${Math.floor(d.startSec / 60)}m` : ''}
                          </span>
                        </div>
                      </div>
                    ))}
                  </>
                )}
              </div>
            );
          })()}
        </div>

        <div className="modal-footer">
          <div>
            {step > 1 && (
              <button className="btn btn-secondary" onClick={() => setStep((s) => (s - 1) as 1 | 2 | 3)}>
                <ArrowLeft size={15} /> Back
              </button>
            )}
          </div>
          <div className="flex-row">
            <button className="btn btn-ghost" onClick={resetAndClose}>
              Cancel
            </button>
            {step === 1 && (
              <button
                id="wiz-next-btn"
                className="btn btn-primary"
                onClick={() => {
                  if (!title.trim()) {
                    toast('Enter a course title to continue.', 'error');
                    return;
                  }
                  setStep(2);
                }}
              >
                Next <ArrowRight size={15} />
              </button>
            )}
            {step === 2 && (
              <button className="btn btn-secondary" onClick={() => setStep(3)}>
                Review ({drafts.length}) <ArrowRight size={15} />
              </button>
            )}
            {step === 3 && (() => {
              const includedCount = drafts.filter((d) => d.selected).length;
              return (
                <button
                  id="wiz-create-btn"
                  className="btn btn-primary"
                  onClick={handleFinish}
                  disabled={creating}
                >
                  <Check size={16} />
                  {creating
                    ? 'Creating...'
                    : includedCount > 0
                      ? `Create Course (${includedCount})`
                      : 'Create Empty Course'}
                </button>
              );
            })()}
          </div>
        </div>
      </div>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import { Loader2, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { ChapterMode, ChapterSourceEditor } from './ChapterSourceEditor';
import { formatTimestamp, parseTimestampToSec, uid } from '../lib/format';
import { segmentTranscriptToTopics } from '../lib/transcript';
import {
  fetchYouTubeIntel,
  formatChaptersAsDescriptionText,
  getActivePlatformLabel,
} from '../lib/transcriptFetcher';
import {
  buildAutoChunks,
  fetchOEmbedMetadata,
  fetchVideosViaApi,
  getYouTubeThumbnail,
  parseChaptersFromDescription,
  parseYouTubeUrl,
} from '../lib/youtube';
import { useApp } from '../state/AppContext';
import { Chapter, Priority, ResourceLink, VideoItem } from '../types/models';

interface Props {
  open: boolean;
  courseId: string;
  moduleId: string;
  editingVideo?: VideoItem | null;
  onClose: () => void;
}

export const AddVideoModal: React.FC<Props> = ({ open, courseId, moduleId, editingVideo, onClose }) => {
  const { addVideo, updateVideo, settings, toast } = useApp();

  const [urlInput, setUrlInput] = useState(editingVideo?.url ?? '');
  const [title, setTitle] = useState(editingVideo?.title ?? '');
  const [durationInput, setDurationInput] = useState(
    editingVideo ? `${Math.max(1, Math.round(editingVideo.durationSec / 60))}` : '45'
  );
  const [priority, setPriority] = useState<Priority>(editingVideo?.priority ?? 'medium');
  const [chapterText, setChapterText] = useState(
    editingVideo?.chapters && editingVideo.chapters.some((c) => !c.isAutoChunk)
      ? editingVideo.chapters
          .map((c) => `${formatTimestamp(c.startSec)} ${c.title}`)
          .join('\n')
      : ''
  );
  const [transcriptText, setTranscriptText] = useState('');
  const [chapterMode, setChapterMode] = useState<ChapterMode>(
    editingVideo?.chapters?.some((c) => c.source === 'creator' || (!c.isAutoChunk && !c.source))
      ? 'description'
      : editingVideo?.chapters?.some((c) => c.source === 'transcript')
        ? 'transcript'
        : 'description'
  );
  const [sensitivity, setSensitivity] = useState(0.5);
  const [resources, setResources] = useState<ResourceLink[]>(editingVideo?.resources ?? []);
  const [resLabel, setResLabel] = useState('');
  const [resUrl, setResUrl] = useState('');
  const [fetchingSource, setFetchingSource] = useState<'description' | 'transcript' | 'all' | null>(null);
  const fetching = fetchingSource !== null;

  const computedDurationSec = useMemo(() => {
    const durParsed = durationInput.includes(':')
      ? parseTimestampToSec(durationInput)
      : Math.max(1, Number(durationInput) || 45) * 60;
    return Math.max(60, durParsed ?? 2700);
  }, [durationInput]);

  if (!open) return null;

  const handleFetchDetails = async (focus: 'description' | 'transcript' | 'all' = 'all') => {
    const parsed = parseYouTubeUrl(urlInput);
    if (!parsed?.youtubeId) {
      toast('Enter a valid YouTube video URL first.', 'error');
      return;
    }
    setFetchingSource(focus);
    try {
      const canUseIntel =
        getActivePlatformLabel() !== 'web' || Boolean(settings.transcriptHelperUrl.trim());

      if (canUseIntel) {
        try {
          const intel = await fetchYouTubeIntel(parsed.youtubeId, {
            helperUrl: settings.transcriptHelperUrl,
          });
          if (intel.title) setTitle(intel.title);
          if (intel.durationSec && intel.durationSec > 0) {
            setDurationInput(`${Math.max(1, Math.round(intel.durationSec / 60))}`);
          }

          let foundCreatorChapters = false;
          if (intel.chapters.length > 0) {
            setChapterText(formatChaptersAsDescriptionText(intel.chapters));
            if (focus !== 'transcript') setChapterMode('description');
            foundCreatorChapters = true;
          } else if (intel.description) {
            const descChapters = parseChaptersFromDescription(intel.description, intel.durationSec, {
              minChapters: 2,
            });
            if (descChapters.length > 0) {
              setChapterText(
                descChapters.map((c) => `${formatTimestamp(c.startSec)} ${c.title}`).join('\n')
              );
              if (focus !== 'transcript') setChapterMode('description');
              foundCreatorChapters = true;
            } else if (focus === 'description' || focus === 'all') {
              setChapterText(intel.description);
              if (focus === 'description') setChapterMode('description');
            }
          }

          if (intel.transcript?.trim()) {
            setTranscriptText(intel.transcript);
            if (focus === 'transcript' || (!foundCreatorChapters && focus === 'all')) {
              setChapterMode('transcript');
            }
          }

          const parts = [`Fetched via ${intel.source}`];
          if (foundCreatorChapters) parts.push('chapters ready');
          else if (intel.description) parts.push('description loaded (no chapter timestamps found)');
          if (intel.transcript?.trim()) parts.push('transcript loaded');
          toast(parts.join(' • '), 'success');
          if (intel.warning && !intel.transcript?.trim() && focus !== 'description') {
            toast(intel.warning, 'info');
          }
          return;
        } catch (err) {
          toast(
            err instanceof Error ? err.message : 'Auto-fetch failed — trying fallback.',
            'info'
          );
        }
      }

      if (settings.youtubeApiKey.trim() && focus !== 'transcript') {
        const items = await fetchVideosViaApi([parsed.youtubeId], settings.youtubeApiKey, settings.autoChunkMinutes);
        const item = items[0];
        if (item) {
          setTitle(item.title);
          setDurationInput(`${Math.max(1, Math.round(item.durationSec / 60))}`);
          if (item.chapters.some((c) => !c.isAutoChunk)) {
            setChapterMode('description');
            setChapterText(
              item.chapters
                .map((c) => `${formatTimestamp(c.startSec)} ${c.title}`)
                .join('\n')
            );
            toast('Fetched description chapters from YouTube API', 'success');
          } else if (item.description) {
            setChapterMode('description');
            setChapterText(item.description);
            toast('Fetched full description from YouTube API (no timestamps detected)', 'info');
          } else {
            toast('Fetched metadata from YouTube API', 'success');
          }
          return;
        }
      }

      if (focus === 'transcript' && getActivePlatformLabel() === 'web' && !settings.transcriptHelperUrl.trim()) {
        toast(
          'On the Web, upload a transcript file, paste it, or configure the local yt-dlp helper in Settings.',
          'info'
        );
        return;
      }

      if (focus === 'description' && getActivePlatformLabel() === 'web' && !settings.transcriptHelperUrl.trim()) {
        toast(
          'On the Web, paste the description manually, add a YouTube API key in Settings, or configure the local yt-dlp helper.',
          'info'
        );
        return;
      }

      const oembed = await fetchOEmbedMetadata(parsed.youtubeId);
      if (oembed?.title) {
        setTitle(oembed.title);
        toast('Fetched title via oEmbed. Paste description/transcript or upload a transcript file below.', 'success');
      } else {
        toast('Could not auto-fetch title (offline or blocked). You can enter it manually.', 'info');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Metadata fetch failed.', 'error');
    } finally {
      setFetchingSource(null);
    }
  };

  const handleAddResource = () => {
    if (!resUrl.trim()) return;
    const normalized = resUrl.trim().startsWith('http') ? resUrl.trim() : `https://${resUrl.trim()}`;
    setResources((prev) => [
      ...prev,
      {
        id: uid('res'),
        label: resLabel.trim() || normalized.replace(/^https?:\/\//, '').slice(0, 36),
        url: normalized,
      },
    ]);
    setResLabel('');
    setResUrl('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseYouTubeUrl(urlInput);
    if (!parsed?.youtubeId) {
      toast('Please enter a valid YouTube video URL.', 'error');
      return;
    }

    let finalDurationSec = computedDurationSec;
    let chapters: Chapter[];

    if (chapterMode === 'transcript' && transcriptText.trim()) {
      const analysis = segmentTranscriptToTopics(transcriptText, {
        totalDurationSec: computedDurationSec,
        sensitivity,
      });
      chapters = analysis.chapters;
      if (analysis.detectedDurationSec > finalDurationSec) {
        finalDurationSec = analysis.detectedDurationSec;
      }
      if (chapters.length === 0) {
        toast('No transcript timestamps found — using fallback chunks.', 'info');
        chapters = buildAutoChunks(finalDurationSec, settings.autoChunkMinutes);
      }
    } else if (chapterMode === 'description' && chapterText.trim()) {
      chapters = parseChaptersFromDescription(chapterText, finalDurationSec);
      if (chapters.length > 0) {
        const lastEnd = chapters[chapters.length - 1].endSec;
        if (lastEnd > finalDurationSec) finalDurationSec = lastEnd;
      } else {
        toast('No timestamps recognized in the description — using fallback chunks.', 'info');
        chapters = buildAutoChunks(finalDurationSec, settings.autoChunkMinutes);
      }
    } else if (
      editingVideo &&
      editingVideo.chapters.length > 0 &&
      editingVideo.durationSec === finalDurationSec &&
      chapterMode !== 'auto'
    ) {
      chapters = editingVideo.chapters;
    } else {
      chapters = buildAutoChunks(finalDurationSec, settings.autoChunkMinutes);
    }

    if (editingVideo) {
      await updateVideo(editingVideo.id, {
        youtubeId: parsed.youtubeId,
        url: parsed.url,
        title: title.trim() || editingVideo.title,
        durationSec: finalDurationSec,
        priority,
        chapters,
        resources,
        thumbnailUrl: getYouTubeThumbnail(parsed.youtubeId),
      });
      toast('Video updated', 'success');
    } else {
      await addVideo({
        courseId,
        moduleId,
        youtubeId: parsed.youtubeId,
        url: parsed.url,
        title: title.trim() || `Lesson (${parsed.youtubeId})`,
        thumbnailUrl: getYouTubeThumbnail(parsed.youtubeId),
        durationSec: finalDurationSec,
        priority,
        tags: [],
        chapters,
        resources,
        lastPositionSec: parsed.startSec,
      });
    }
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel wide" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="modal-header">
          <h2>{editingVideo ? 'Edit Video & Topic Chapters' : 'Add YouTube Video'}</h2>
          <button className="btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div className="modal-body">
            <div className="field">
              <label className="field-label" htmlFor="vid-url">
                YouTube URL or Video ID *
              </label>
              <div className="flex-row">
                <input
                  id="vid-url"
                  className="input mono"
                  placeholder="https://www.youtube.com/watch?v=..."
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  required
                  autoFocus
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => handleFetchDetails('all')}
                  disabled={fetching}
                >
                  {fetching ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
                  Fetch
                </button>
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="vid-title">
                Lesson title
              </label>
              <input
                id="vid-title"
                className="input"
                placeholder="e.g., JavaScript Functions & Array Methods"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div className="field-row">
              <div className="field">
                <label className="field-label" htmlFor="vid-dur">
                  Duration (minutes or hh:mm:ss)
                </label>
                <input
                  id="vid-dur"
                  className="input mono"
                  placeholder="45 or 1:25:00"
                  value={durationInput}
                  onChange={(e) => setDurationInput(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="vid-priority">
                  Priority
                </label>
                <select
                  id="vid-priority"
                  className="select"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as Priority)}
                >
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </div>
            </div>

            <div className="field">
              <span className="field-label">Topic & Chapter Detection</span>
              <ChapterSourceEditor
                durationSec={computedDurationSec}
                autoChunkMinutes={settings.autoChunkMinutes}
                descriptionText={chapterText}
                onDescriptionTextChange={setChapterText}
                transcriptText={transcriptText}
                onTranscriptTextChange={setTranscriptText}
                mode={chapterMode}
                onModeChange={setChapterMode}
                sensitivity={sensitivity}
                onSensitivityChange={setSensitivity}
                onFetchDescription={() => handleFetchDetails('description')}
                onFetchTranscript={() => handleFetchDetails('transcript')}
                fetchingSource={fetchingSource === 'description' || fetchingSource === 'transcript' ? fetchingSource : null}
                fetchDisabled={!urlInput.trim()}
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

            <div className="field">
              <span className="field-label">Attached resources (docs, GitHub, slides)</span>
              <div className="flex-row flex-wrap">
                <input
                  className="input"
                  style={{ flex: '1 1 140px', minWidth: 0 }}
                  placeholder="Label (e.g., GitHub repo)"
                  value={resLabel}
                  onChange={(e) => setResLabel(e.target.value)}
                />
                <input
                  className="input"
                  style={{ flex: '2 1 180px', minWidth: 0 }}
                  placeholder="https://..."
                  value={resUrl}
                  onChange={(e) => setResUrl(e.target.value)}
                />
                <button type="button" className="btn btn-secondary" onClick={handleAddResource} aria-label="Add resource">
                  <Plus size={15} />
                </button>
              </div>
              {resources.length > 0 && (
                <div className="stack-sm" style={{ marginTop: 4 }}>
                  {resources.map((r) => (
                    <div key={r.id} className="flex-between" style={{ padding: '6px 10px', borderRadius: 8, background: 'var(--bg-elevated)' }}>
                      <a href={r.url} target="_blank" rel="noopener noreferrer" className="truncate" style={{ fontSize: 13 }}>
                        {r.label}
                      </a>
                      <button
                        type="button"
                        className="btn-icon"
                        onClick={() => setResources((prev) => prev.filter((x) => x.id !== r.id))}
                        aria-label="Remove resource"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="modal-footer">
            <span className="field-hint">Tip: You can also split/merge chapters while watching.</span>
            <div className="flex-row">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" id="save-video-btn" className="btn btn-primary">
                {editingVideo ? 'Save changes' : 'Add video'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

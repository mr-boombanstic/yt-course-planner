import React, { useRef, useState } from 'react';
import { Cloud, Download, KeyRound, Moon, Sun, Trash2, Upload } from 'lucide-react';
import { ShareExportModal } from '../components/ShareExportModal';
import { validateBackup } from '../lib/sharing';
import { useApp } from '../state/AppContext';

export const SettingsView: React.FC = () => {
  const { settings, updateSettings, toggleTheme, importBackup, clearAllData, toast, courses, videos } = useApp();
  const [apiKeyDraft, setApiKeyDraft] = useState(settings.youtubeApiKey);
  const [helperUrlDraft, setHelperUrlDraft] = useState(settings.transcriptHelperUrl ?? '');
  const [exportOpen, setExportOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const backup = validateBackup(JSON.parse(await file.text()));
      const replace = window.confirm(
        `Found ${backup.courses.length} course(s). Click OK to MERGE them alongside existing courses, or Cancel to abort.`
      );
      if (!replace) return;
      await importBackup(backup, 'merge');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Invalid backup file', 'error');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="page-container" style={{ maxWidth: 820 }}>
      <div className="page-header">
        <div className="page-header-text">
          <h1>Settings & Data</h1>
          <p className="page-subtitle">
            Customize anti-boredom chunking, Pomodoro timing, optional YouTube API integration, and local backups.
          </p>
        </div>
      </div>

      {/* Appearance & Study Preferences */}
      <section className="surface stack-md">
        <h2>Study Experience</h2>
        <div className="flex-between">
          <div>
            <div style={{ fontWeight: 600 }}>Theme</div>
            <div className="field-hint">Dark-first studio mode or crisp light mode.</div>
          </div>
          <button className="btn btn-secondary btn-sm" onClick={toggleTheme}>
            {settings.theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
            Switch to {settings.theme === 'dark' ? 'Light' : 'Dark'}
          </button>
        </div>

        <div className="divider" />

        <div className="field-row">
          <div className="field">
            <label className="field-label" htmlFor="set-chunk">
              Auto-chunk length (minutes)
            </label>
            <select
              id="set-chunk"
              className="select"
              value={settings.autoChunkMinutes}
              onChange={(e) => updateSettings({ autoChunkMinutes: Number(e.target.value) })}
            >
              <option value={10}>10 minutes (ultra-short)</option>
              <option value={12}>12 minutes (recommended)</option>
              <option value={15}>15 minutes</option>
              <option value={20}>20 minutes</option>
            </select>
          </div>
          <div className="field">
            <label className="field-label" htmlFor="set-speed">
              Default playback speed
            </label>
            <select
              id="set-speed"
              className="select"
              value={settings.defaultPlaybackRate}
              onChange={(e) => updateSettings({ defaultPlaybackRate: Number(e.target.value) })}
            >
              {[1, 1.25, 1.5, 1.75, 2].map((s) => (
                <option key={s} value={s}>
                  {s}×
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="field-row">
          <div className="field">
            <label className="field-label" htmlFor="set-pomo-work">
              Pomodoro focus sprint (minutes)
            </label>
            <input
              id="set-pomo-work"
              type="number"
              min={5}
              max={90}
              className="input tabular"
              value={settings.pomodoroWorkMinutes}
              onChange={(e) => updateSettings({ pomodoroWorkMinutes: Math.max(5, Number(e.target.value) || 25) })}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="set-daily-goal">
              Daily study goal (minutes)
            </label>
            <input
              id="set-daily-goal"
              type="number"
              min={5}
              max={480}
              className="input tabular"
              value={settings.dailyGoalMinutes}
              onChange={(e) => updateSettings({ dailyGoalMinutes: Math.max(5, Number(e.target.value) || 45) })}
            />
          </div>
        </div>

        <div className="stack-sm">
          <label className="checklist-item">
            <input
              type="checkbox"
              checked={settings.promptPauseNoteOnExit}
              onChange={(e) => updateSettings({ promptPauseNoteOnExit: e.target.checked })}
            />
            <span>Prompt for a “Where I stopped” pause note when wrapping up a lesson</span>
          </label>
          <label className="checklist-item">
            <input
              type="checkbox"
              checked={settings.promptActiveRecallOnChunk}
              onChange={(e) => updateSettings({ promptActiveRecallOnChunk: e.target.checked })}
            />
            <span>Prompt active-recall check-in (“Write 1 thing you learned”) after each chunk</span>
          </label>
          <label className="checklist-item">
            <input
              type="checkbox"
              checked={settings.enableRewards}
              onChange={(e) => updateSettings({ enableRewards: e.target.checked })}
            />
            <span>Show lightweight confetti & completion celebrations</span>
          </label>
        </div>
      </section>

      {/* Auto-Fetch Transcripts & Chapters (yt-dlp / Native) */}
      <section className="surface stack-md">
        <div className="flex-row">
          <Download size={17} style={{ color: 'var(--teal)' }} />
          <h2>Auto-Fetch Transcripts & Chapters (yt-dlp)</h2>
        </div>
        <p className="field-hint">
          • <strong>Windows / Linux app</strong>: Automatically runs your local <code>yt-dlp</code> (if installed) and falls back to native Rust HTTP extraction — no browser CORS block.<br />
          • <strong>Android app</strong>: Uses native Android HTTP (<code>CapacitorHttp</code>) directly on the phone to fetch descriptions & captions.<br />
          • <strong>Web browser</strong>: Optionally run <code>python3 scripts/transcript-server.py</code> on your machine (requires <code>pip install -U yt-dlp</code>) and enter its URL below.
        </p>
        <div className="flex-row flex-wrap">
          <input
            type="url"
            className="input mono"
            style={{ flex: '1 1 200px', minWidth: 0 }}
            placeholder="http://127.0.0.1:8765"
            value={helperUrlDraft}
            onChange={(e) => setHelperUrlDraft(e.target.value)}
          />
          <button
            className="btn btn-primary btn-sm"
            onClick={async () => {
              await updateSettings({ transcriptHelperUrl: helperUrlDraft.trim() });
              toast(
                helperUrlDraft.trim() ? 'Local yt-dlp helper URL saved' : 'Local yt-dlp helper URL cleared',
                'success'
              );
            }}
          >
            Save URL
          </button>
          <button
            className="btn btn-secondary btn-sm"
            onClick={async () => {
              const base = helperUrlDraft.trim().replace(/\/+$/, '');
              if (!base) {
                toast('Enter a helper URL like http://127.0.0.1:8765 first.', 'info');
                return;
              }
              try {
                const res = await fetch(`${base}/health`);
                const json = (await res.json()) as { ok?: boolean; ytDlpAvailable?: boolean };
                if (res.ok && json.ok) {
                  toast(
                    json.ytDlpAvailable
                      ? 'Helper connected & yt-dlp detected!'
                      : 'Helper connected, but yt-dlp is not installed (run pip install -U yt-dlp).',
                    json.ytDlpAvailable ? 'success' : 'info'
                  );
                } else {
                  toast('Helper responded with an unexpected error.', 'error');
                }
              } catch {
                toast('Could not reach helper server. Make sure scripts/transcript-server.py is running.', 'error');
              }
            }}
          >
            Test helper
          </button>
        </div>
      </section>

      {/* Optional YouTube Data API Key */}
      <section className="surface stack-md">
        <div className="flex-row">
          <KeyRound size={17} style={{ color: 'var(--accent)' }} />
          <h2>Optional YouTube Data API v3 Key</h2>
        </div>
        <p className="field-hint">
          StudyTube works completely without an API key. Add your own key here only if you want 1-click full playlist import, exact video durations, and automatic description chapter extraction. Your key stays strictly in local device storage and is only sent directly to Google’s YouTube API.
        </p>
        <div className="flex-row flex-wrap">
          <input
            type="password"
            className="input mono"
            style={{ flex: '1 1 200px', minWidth: 0 }}
            placeholder="AIza..."
            value={apiKeyDraft}
            onChange={(e) => setApiKeyDraft(e.target.value)}
          />
          <button
            className="btn btn-primary btn-sm"
            onClick={async () => {
              await updateSettings({ youtubeApiKey: apiKeyDraft.trim() });
              toast(apiKeyDraft.trim() ? 'YouTube API key saved locally' : 'YouTube API key cleared', 'success');
            }}
          >
            Save key
          </button>
        </div>
      </section>

      {/* Storage, Sync Adapter & Backups */}
      <section className="surface stack-md">
        <div className="flex-row">
          <Cloud size={17} style={{ color: 'var(--teal)' }} />
          <h2>Local-First Storage & Sync Adapter</h2>
        </div>
        <p className="field-hint">
          Active provider: <strong>Local Device Storage (IndexedDB)</strong> — {courses.length} course(s), {videos.length} video(s). The data layer uses a pluggable <code>SyncProvider</code> interface so cloud sync (Firebase/Firestore, Supabase, or a self-hosted server) can be connected later with zero UI refactor.
        </p>
        <div className="flex-row flex-wrap">
          <button className="btn btn-secondary btn-sm" onClick={() => setExportOpen(true)}>
            <Download size={14} /> Export JSON backup
          </button>
          <button className="btn btn-secondary btn-sm" onClick={() => fileRef.current?.click()}>
            <Upload size={14} /> Import JSON backup
          </button>
          <input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" onChange={handleImportFile} />
          <button
            className="btn btn-danger btn-sm"
            onClick={async () => {
              if (window.confirm('Delete ALL local courses, videos, notes, and history? This cannot be undone.')) {
                await clearAllData();
              }
            }}
          >
            <Trash2 size={14} /> Clear all local data
          </button>
        </div>
      </section>

      <ShareExportModal open={exportOpen} onClose={() => setExportOpen(false)} />
    </div>
  );
};

import React, { useRef } from 'react';
import { BookmarkCheck, Clock, Layers, Plus, Upload } from 'lucide-react';
import { validateBackup } from '../lib/sharing';
import { useApp } from '../state/AppContext';

export const EmptyOnboarding: React.FC = () => {
  const { setCourseWizardOpen, importBackup, toast } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const backup = validateBackup(JSON.parse(text));
      await importBackup(backup, 'merge');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not import JSON file.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <section className="onboarding-hero">
      <div className="onboarding-icon-wrap">
        <Layers size={28} />
      </div>
      <h1 className="onboarding-title">Turn long YouTube videos into calm, focused courses</h1>
      <p className="onboarding-desc">
        Build structured courses from any YouTube links, split marathon videos into bite-sized chunks,
        always resume right where you left off, and let the planner fit exact chapters into the time you have today.
      </p>
      <div className="onboarding-actions">
        <button
          id="empty-create-course-btn"
          className="btn btn-primary btn-lg"
          onClick={() => setCourseWizardOpen(true)}
        >
          <Plus size={18} />
          Create your first course
        </button>
        <button
          id="empty-import-json-btn"
          className="btn btn-secondary btn-lg"
          onClick={() => fileRef.current?.click()}
        >
          <Upload size={17} />
          Import JSON / Course Backup
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          onChange={handleImportFile}
        />
      </div>

      <div className="onboarding-pillars">
        <div className="pillar-card">
          <div className="flex-row">
            <BookmarkCheck size={17} style={{ color: 'var(--teal)' }} />
            <h3>Never lose your place</h3>
          </div>
          <p>
            Exact timestamps, “last pause” recap notes, days-since-watched indicators, and 30s/2m rewind buttons bring you straight back in.
          </p>
        </div>
        <div className="pillar-card">
          <div className="flex-row">
            <Layers size={17} style={{ color: 'var(--accent)' }} />
            <h3>Beat long-video boredom</h3>
          </div>
          <p>
            Paste description timestamps or auto-split videos into 12-minute focus chunks with Pomodoro breaks and active-recall check-ins.
          </p>
        </div>
        <div className="pillar-card">
          <div className="flex-row">
            <Clock size={17} style={{ color: 'var(--warning)' }} />
            <h3>Smart time-budget planner</h3>
          </div>
          <p>
            Only have 60 minutes for 3 videos? Get the exact portions that fit cleanly—factoring in playback speed and chapter boundaries.
          </p>
        </div>
      </div>
    </section>
  );
};

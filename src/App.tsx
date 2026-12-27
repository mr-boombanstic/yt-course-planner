import React from 'react';
import { CheckCircle2, Download, Info, X, XCircle } from 'lucide-react';
import { CourseWizardModal } from './components/CourseWizardModal';
import { SearchPalette } from './components/SearchPalette';
import { Sidebar } from './components/Sidebar';
import { useApp } from './state/AppContext';
import { AnalyticsView } from './views/AnalyticsView';
import { CourseDetailView } from './views/CourseDetailView';
import { CoursesView } from './views/CoursesView';
import { HomeView } from './views/HomeView';
import { NotesView } from './views/NotesView';
import { PlannerView } from './views/PlannerView';
import { SettingsView } from './views/SettingsView';
import { WatchView } from './views/WatchView';

export const App: React.FC = () => {
  const {
    ready,
    view,
    toasts,
    dismissToast,
    pendingImport,
    clearPendingImport,
    importBackup,
    navigate,
  } = useApp();

  if (!ready) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--bg-canvas)',
          color: 'var(--text-secondary)',
          fontFamily: 'var(--font-display)',
          fontWeight: 600,
        }}
      >
        Loading StudyTube...
      </div>
    );
  }

  const isWatch = view.name === 'watch';

  return (
    <div className="app-shell">
      <Sidebar />

      <main className={`app-main ${isWatch ? 'watch-mode' : ''}`}>
        {view.name === 'home' && <HomeView />}
        {view.name === 'courses' && <CoursesView />}
        {view.name === 'course-detail' && <CourseDetailView courseId={view.courseId} />}
        {view.name === 'planner' && (
          <PlannerView
            preselectedCourseId={view.preselectedCourseId}
            preselectedVideoIds={view.preselectedVideoIds}
            initialBudgetMinutes={view.initialBudgetMinutes}
          />
        )}
        {view.name === 'watch' && (
          <WatchView
            videoId={view.videoId}
            startAtSec={view.startAtSec}
            queue={view.queue}
            queueIndex={view.queueIndex}
          />
        )}
        {view.name === 'notes' && <NotesView initialKind={view.filterKind} />}
        {view.name === 'analytics' && <AnalyticsView />}
        {view.name === 'settings' && <SettingsView />}
      </main>

      <CourseWizardModal />
      <SearchPalette />

      {/* Share-link Import Confirmation Modal */}
      {pendingImport && (
        <div className="modal-backdrop" onClick={clearPendingImport}>
          <div className="modal-panel" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="modal-header">
              <div className="flex-row">
                <Download size={18} style={{ color: 'var(--teal)' }} />
                <h2>Import Shared Course?</h2>
              </div>
              <button className="btn-icon" onClick={clearPendingImport} aria-label="Close">
                <X size={17} />
              </button>
            </div>
            <div className="modal-body">
              <p>
                This link contains <strong>{pendingImport.courses.length}</strong> course(s) and{' '}
                <strong>{pendingImport.videos.length}</strong> video(s):
              </p>
              <div className="stack-sm">
                {pendingImport.courses.map((c) => (
                  <div key={c.id} className="note-card" style={{ padding: '10px 12px' }}>
                    <strong>{c.title}</strong>
                    {c.description && <span className="field-hint">{c.description}</span>}
                  </div>
                ))}
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-ghost" onClick={clearPendingImport}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={async () => {
                  await importBackup(pendingImport, 'merge');
                  clearPendingImport();
                  navigate({ name: 'courses' });
                }}
              >
                Import course
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notifications */}
      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast-item ${t.kind}`} onClick={() => dismissToast(t.id)}>
            {t.kind === 'success' && <CheckCircle2 size={16} style={{ color: 'var(--success)' }} />}
            {t.kind === 'error' && <XCircle size={16} style={{ color: 'var(--danger)' }} />}
            {t.kind === 'info' && <Info size={16} style={{ color: 'var(--accent)' }} />}
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

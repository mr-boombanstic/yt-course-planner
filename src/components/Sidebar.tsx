import React, { useMemo } from 'react';
import {
  BarChart3,
  BookOpen,
  Clock,
  Flame,
  Home,
  Moon,
  NotebookPen,
  Plus,
  Search,
  Settings,
  Sun,
} from 'lucide-react';
import { computeStreakSummary } from '../lib/streaks';
import { useApp } from '../state/AppContext';
import { AppView } from '../types/models';

const NAV_ITEMS: Array<{ id: AppView['name']; label: string; icon: React.ComponentType<{ size?: number }> }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'courses', label: 'Courses', icon: BookOpen },
  { id: 'planner', label: 'Time Planner', icon: Clock },
  { id: 'notes', label: 'Notes', icon: NotebookPen },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
];

export const Sidebar: React.FC = () => {
  const {
    view,
    navigate,
    courses,
    notes,
    sessions,
    videos,
    settings,
    toggleTheme,
    setSearchOpen,
    setCourseWizardOpen,
  } = useApp();

  const streaks = useMemo(
    () => computeStreakSummary(sessions, videos, notes, settings.dailyGoalMinutes),
    [sessions, videos, notes, settings.dailyGoalMinutes]
  );

  const isActive = (name: AppView['name']) => {
    if (view.name === name) return true;
    if (name === 'courses' && view.name === 'course-detail') return true;
    return false;
  };

  return (
    <>
      {/* Mobile Top Bar */}
      <header className="mobile-topbar">
        <button className="brand-row" style={{ width: 'auto', padding: 0 }} onClick={() => navigate({ name: 'home' })}>
          <img src="/icon.svg" alt="StudyTube" className="brand-mark" style={{ width: 28, height: 28 }} />
          <span className="brand-name" style={{ fontSize: '1rem' }}>
            StudyTube
          </span>
        </button>
        <div className="mobile-topbar-actions">
          <button
            id="mobile-new-course-btn"
            className="btn-icon bordered"
            onClick={() => setCourseWizardOpen(true)}
            aria-label="New course"
            style={{ background: 'var(--accent)', color: 'var(--text-inverse)', borderColor: 'transparent' }}
          >
            <Plus size={17} />
          </button>
          <button
            id="mobile-search-btn"
            className="btn-icon bordered"
            onClick={() => setSearchOpen(true)}
            aria-label="Search"
          >
            <Search size={17} />
          </button>
          <button
            id="mobile-theme-btn"
            className="btn-icon bordered"
            onClick={toggleTheme}
            aria-label="Toggle theme"
          >
            {settings.theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <button
            id="mobile-settings-btn"
            className="btn-icon bordered"
            onClick={() => navigate({ name: 'settings' })}
            aria-label="Settings"
          >
            <Settings size={17} />
          </button>
        </div>
      </header>

      {/* Desktop Sidebar */}
      <aside className="sidebar" aria-label="Primary navigation">
        <button className="brand-row" onClick={() => navigate({ name: 'home' })} id="brand-home-btn">
          <img src="/icon.svg" alt="" className="brand-mark" />
          <span>
            <span className="brand-name">StudyTube</span>
            <span className="brand-tag">Focused YT Courses</span>
          </span>
        </button>

        <button
          id="sidebar-search-btn"
          className="sidebar-search-btn"
          onClick={() => setSearchOpen(true)}
        >
          <span className="sidebar-search-left">
            <Search size={14} />
            <span>Search...</span>
          </span>
          <span className="kbd">⌘K</span>
        </button>

        <button
          id="sidebar-new-course-btn"
          className="btn btn-primary"
          style={{ width: '100%' }}
          onClick={() => setCourseWizardOpen(true)}
        >
          <Plus size={16} />
          New Course
        </button>

        <nav className="nav-group">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const badge =
              id === 'courses' && courses.length > 0
                ? courses.length
                : id === 'notes' && notes.length > 0
                  ? notes.length
                  : undefined;
            return (
              <button
                key={id}
                id={`nav-${id}`}
                className={`nav-item ${isActive(id) ? 'active' : ''}`}
                onClick={() => navigate({ name: id } as AppView)}
              >
                <Icon size={17} />
                <span>{label}</span>
                {badge !== undefined && <span className="nav-badge">{badge}</span>}
              </button>
            );
          })}
          <button
            id="nav-settings"
            className={`nav-item ${view.name === 'settings' ? 'active' : ''}`}
            onClick={() => navigate({ name: 'settings' })}
          >
            <Settings size={17} />
            <span>Settings</span>
          </button>
        </nav>

        <div className="sidebar-footer">
          <div className="streak-chip">
            <span className="streak-chip-left">
              <Flame size={15} style={{ color: streaks.currentStreak > 0 ? 'var(--warning)' : 'var(--text-muted)' }} />
              <span className="tabular">{streaks.currentStreak}d streak</span>
            </span>
            <span className="field-hint tabular">
              {streaks.todayMinutes}/{settings.dailyGoalMinutes}m
            </span>
          </div>
          <div className="sidebar-footer-actions">
            <button
              id="sidebar-theme-toggle"
              className="btn btn-secondary btn-sm"
              style={{ flex: 1 }}
              onClick={toggleTheme}
            >
              {settings.theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
              {settings.theme === 'dark' ? 'Light mode' : 'Dark mode'}
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Bottom Nav */}
      <nav className="bottom-nav" aria-label="Mobile navigation">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            className={`bottom-nav-btn ${isActive(id) ? 'active' : ''}`}
            onClick={() => navigate({ name: id } as AppView)}
          >
            <Icon size={19} />
            <span>{id === 'planner' ? 'Plan' : label}</span>
          </button>
        ))}
      </nav>
    </>
  );
};

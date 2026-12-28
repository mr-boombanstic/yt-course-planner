(function () {
  'use strict';

  const Utils = globalThis.StudyTubeExtUtils;

  const refreshBtn = document.getElementById('refresh-btn');
  const statusText = document.getElementById('status-text');
  const emptyState = document.getElementById('empty-state');
  const videoView = document.getElementById('video-view');

  const videoThumb = document.getElementById('video-thumb');
  const videoTitle = document.getElementById('video-title');
  const videoChannel = document.getElementById('video-channel');
  const chipDuration = document.getElementById('chip-duration');
  const chipChapters = document.getElementById('chip-chapters');

  const tabNew = document.getElementById('tab-new');
  const tabExisting = document.getElementById('tab-existing');
  const panelNew = document.getElementById('panel-new');
  const panelExisting = document.getElementById('panel-existing');
  const courseTitleInput = document.getElementById('course-title-input');
  const firstModuleInput = document.getElementById('first-module-input');
  const courseSelect = document.getElementById('course-select');
  const moduleSelect = document.getElementById('module-select');
  const newModuleWrap = document.getElementById('new-module-wrap');
  const newModuleInput = document.getElementById('new-module-input');
  const existingHint = document.getElementById('existing-hint');

  const startTimeRow = document.getElementById('start-time-row');
  const useCurrentTime = document.getElementById('use-current-time');
  const startTimeLabel = document.getElementById('start-time-label');

  const sendDesktopBtn = document.getElementById('send-desktop-btn');
  const downloadJsonBtn = document.getElementById('download-json-btn');
  const feedback = document.getElementById('feedback');

  const optInPageBtn = document.getElementById('opt-inpage-btn');
  const optChunkMin = document.getElementById('opt-chunk-min');

  const CREATE_NEW_MODULE_VALUE = '__new_module__';

  let currentVideo = null;
  let targetMode = 'new-course';
  let desktopOnline = false;
  let desktopCourses = [];

  function setFeedback(text, kind) {
    feedback.textContent = text;
    feedback.className = 'feedback ' + (kind ? 'is-' + kind : '');
    feedback.classList.remove('hidden');
  }

  function setTargetMode(mode) {
    targetMode = mode;
    const isNew = mode === 'new-course';
    tabNew.classList.toggle('is-active', isNew);
    tabNew.setAttribute('aria-selected', String(isNew));
    tabExisting.classList.toggle('is-active', !isNew);
    tabExisting.setAttribute('aria-selected', String(!isNew));
    panelNew.classList.toggle('hidden', !isNew);
    panelExisting.classList.toggle('hidden', isNew);
  }

  function updateNewModuleVisibility() {
    const show = moduleSelect.value === CREATE_NEW_MODULE_VALUE;
    newModuleWrap.classList.toggle('hidden', !show);
  }

  function renderModulesDropdown() {
    moduleSelect.innerHTML = '';
    const selectedCourse = desktopCourses.find((c) => c.id === courseSelect.value);
    if (!desktopOnline || !selectedCourse) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = desktopOnline ? 'Select a course first' : 'Desktop app offline';
      moduleSelect.appendChild(opt);
      moduleSelect.disabled = true;
      updateNewModuleVisibility();
      return;
    }

    moduleSelect.disabled = false;
    const mods = Array.isArray(selectedCourse.modules) ? selectedCourse.modules : [];
    for (const m of mods) {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = `${m.title} (${m.videoCount || 0})`;
      moduleSelect.appendChild(opt);
    }

    const createOpt = document.createElement('option');
    createOpt.value = CREATE_NEW_MODULE_VALUE;
    createOpt.textContent = '+ Create new module...';
    moduleSelect.appendChild(createOpt);

    if (mods.length === 0) {
      moduleSelect.value = CREATE_NEW_MODULE_VALUE;
    }
    updateNewModuleVisibility();
  }

  function renderCoursesDropdown() {
    courseSelect.innerHTML = '';
    if (!desktopOnline || desktopCourses.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = desktopOnline ? 'No courses yet — use "New course"' : 'Desktop app offline';
      courseSelect.appendChild(opt);
      courseSelect.disabled = true;
      existingHint.classList.toggle('hidden', desktopOnline);
      renderModulesDropdown();
      return;
    }

    courseSelect.disabled = false;
    existingHint.classList.add('hidden');
    for (const c of desktopCourses) {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = `${c.title} (${c.videoCount || 0})`;
      courseSelect.appendChild(opt);
    }
    renderModulesDropdown();
  }

  function checkDesktopConnection() {
    refreshBtn.className = 'status-pill is-checking';
    statusText.textContent = 'Checking...';

    chrome.runtime.sendMessage({ type: 'GET_DESKTOP_STATUS' }, (status) => {
      desktopOnline = Boolean(status && status.online);
      refreshBtn.className = 'status-pill ' + (desktopOnline ? 'is-online' : 'is-offline');
      statusText.textContent = desktopOnline ? 'Desktop Ready' : 'Desktop Offline';
      sendDesktopBtn.textContent = desktopOnline
        ? 'Send to StudyTube Desktop'
        : 'Send to Desktop (app closed)';

      if (desktopOnline) {
        chrome.runtime.sendMessage({ type: 'GET_DESKTOP_COURSES' }, (res) => {
          desktopCourses = res && Array.isArray(res.courses) ? res.courses : [];
          renderCoursesDropdown();
        });
      } else {
        desktopCourses = [];
        renderCoursesDropdown();
      }
    });
  }

  function renderVideo(video) {
    currentVideo = video;
    emptyState.classList.add('hidden');
    videoView.classList.remove('hidden');

    videoThumb.src = video.thumbnailUrl || `https://i.ytimg.com/vi/${video.youtubeId}/hqdefault.jpg`;
    videoTitle.textContent = video.title || 'YouTube Video';
    videoChannel.textContent = video.channelTitle || 'YouTube';

    if (video.durationSec > 0) {
      chipDuration.textContent = Utils.formatTimestamp(video.durationSec);
      chipDuration.classList.remove('hidden');
    } else {
      chipDuration.textContent = 'Duration auto-fetched';
      chipDuration.classList.remove('hidden');
    }

    if (video.chaptersFound >= 2) {
      chipChapters.textContent = `${video.chaptersFound} chapters found`;
      chipChapters.classList.remove('hidden');
    } else {
      chipChapters.textContent = 'Auto-fetch description/transcript';
      chipChapters.classList.remove('hidden');
    }

    courseTitleInput.value = video.title || 'YouTube Course';

    if (video.currentTimeSec >= 5) {
      startTimeLabel.textContent = `Start from current time (${Utils.formatTimestamp(video.currentTimeSec)})`;
      startTimeRow.classList.remove('hidden');
    } else {
      startTimeRow.classList.add('hidden');
    }
  }

  function loadActiveTabVideo() {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs && tabs[0];
      if (!tab || !tab.url) {
        emptyState.classList.remove('hidden');
        return;
      }

      const youtubeId = Utils.parseVideoIdFromUrl(tab.url);
      if (!youtubeId) {
        emptyState.classList.remove('hidden');
        return;
      }

      // Ask content script for live DOM details first.
      chrome.tabs.sendMessage(tab.id, { type: 'GET_VIDEO_INFO' }, (res) => {
        if (!chrome.runtime.lastError && res && res.video) {
          renderVideo(res.video);
          return;
        }
        // Fallback if tab was open before extension install/reload.
        renderVideo({
          youtubeId,
          url: `https://www.youtube.com/watch?v=${youtubeId}`,
          title: (tab.title || 'YouTube Video').replace(/\s*-\s*YouTube\s*$/i, '').trim(),
          channelTitle: '',
          thumbnailUrl: `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`,
          durationSec: 0,
          currentTimeSec: 0,
          description: '',
          chaptersFound: 0,
        });
      });
    });
  }

  tabNew.addEventListener('click', () => setTargetMode('new-course'));
  tabExisting.addEventListener('click', () => setTargetMode('existing-course'));
  courseSelect.addEventListener('change', renderModulesDropdown);
  moduleSelect.addEventListener('change', updateNewModuleVisibility);
  refreshBtn.addEventListener('click', checkDesktopConnection);

  sendDesktopBtn.addEventListener('click', () => {
    if (!currentVideo) return;
    if (targetMode === 'existing-course' && !courseSelect.value) {
      setFeedback('Pick an existing course, or switch to "New course".', 'warn');
      return;
    }

    const creatingNewModule =
      targetMode === 'existing-course' && moduleSelect.value === CREATE_NEW_MODULE_VALUE;
    const newModTitle = creatingNewModule
      ? newModuleInput.value.trim()
      : targetMode === 'new-course'
        ? firstModuleInput.value.trim()
        : '';

    if (creatingNewModule && !newModTitle) {
      setFeedback('Enter a name for the new module, or pick an existing module.', 'warn');
      newModuleInput.focus();
      return;
    }

    sendDesktopBtn.disabled = true;
    sendDesktopBtn.textContent = 'Sending...';
    feedback.classList.add('hidden');

    const payload = {
      youtubeId: currentVideo.youtubeId,
      url: currentVideo.url,
      title: currentVideo.title,
      channelTitle: currentVideo.channelTitle,
      thumbnailUrl: currentVideo.thumbnailUrl,
      durationSec: currentVideo.durationSec,
      currentTimeSec: useCurrentTime.checked ? currentVideo.currentTimeSec : 0,
      description: currentVideo.description || '',
      targetMode,
      courseId: targetMode === 'existing-course' ? courseSelect.value : undefined,
      moduleId:
        targetMode === 'existing-course' && !creatingNewModule && moduleSelect.value
          ? moduleSelect.value
          : undefined,
      newModuleTitle: newModTitle || undefined,
      newCourseTitle: targetMode === 'new-course' ? courseTitleInput.value.trim() || currentVideo.title : undefined,
    };

    chrome.runtime.sendMessage({ type: 'SEND_TO_DESKTOP', payload }, (res) => {
      sendDesktopBtn.disabled = false;
      sendDesktopBtn.textContent = desktopOnline
        ? 'Send to StudyTube Desktop'
        : 'Send to Desktop (app closed)';

      if (chrome.runtime.lastError || !res || !res.ok) {
        setFeedback(
          (res && res.error) ||
            'Could not reach StudyTube Desktop. Open the app or click "Download Course JSON".',
          'warn'
        );
        checkDesktopConnection();
        return;
      }

      setFeedback('Sent! StudyTube Desktop is fetching the description/transcript and adding it now.', 'success');
    });
  });

  downloadJsonBtn.addEventListener('click', () => {
    if (!currentVideo) return;
    const chunkMinutes = Number(optChunkMin.value) || 12;
    const courseTitle =
      targetMode === 'new-course'
        ? courseTitleInput.value.trim() || currentVideo.title
        : currentVideo.title;
    const moduleTitle =
      targetMode === 'new-course'
        ? firstModuleInput.value.trim() || 'Module 1 — Core Lessons'
        : newModuleInput.value.trim() || 'Module 1 — Core Lessons';

    const backup = Utils.buildCourseBackupJson(currentVideo, {
      courseTitle,
      moduleTitle,
      useCurrentTime: useCurrentTime.checked,
      chunkMinutes,
    });
    const filename = Utils.sanitizeFilename(courseTitle);

    chrome.runtime.sendMessage({ type: 'DOWNLOAD_BACKUP_JSON', backup, filename }, (res) => {
      if (chrome.runtime.lastError || !res || !res.ok) {
        setFeedback((res && res.error) || 'Failed to download Course JSON.', 'error');
        return;
      }
      setFeedback(`Saved ${filename}. Import it in StudyTube via Settings → Import JSON.`, 'success');
    });
  });

  chrome.storage.local.get({ showInPageButton: true, chunkMinutes: 12 }, (items) => {
    optInPageBtn.checked = items.showInPageButton !== false;
    optChunkMin.value = String(items.chunkMinutes || 12);
  });

  optInPageBtn.addEventListener('change', () => {
    chrome.storage.local.set({ showInPageButton: optInPageBtn.checked });
  });

  optChunkMin.addEventListener('change', () => {
    chrome.storage.local.set({ chunkMinutes: Number(optChunkMin.value) || 12 });
  });

  checkDesktopConnection();
  loadActiveTabVideo();
})();

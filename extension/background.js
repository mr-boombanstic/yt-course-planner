const BRIDGE_BASE_URL = 'http://127.0.0.1:43821';

async function fetchWithTimeout(url, options = {}, timeoutMs = 2200) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function flashBadge(text, color) {
  try {
    chrome.action.setBadgeText({ text });
    chrome.action.setBadgeBackgroundColor({ color });
    setTimeout(() => {
      chrome.action.setBadgeText({ text: '' });
    }, 3200);
  } catch {
    // Badge API unavailable in some contexts
  }
}

async function getDesktopStatus() {
  try {
    const res = await fetchWithTimeout(`${BRIDGE_BASE_URL}/api/status`, {}, 1800);
    if (!res.ok) return { online: false };
    const data = await res.json();
    return { online: Boolean(data && data.ok), version: data.version || '' };
  } catch {
    return { online: false };
  }
}

async function getDesktopCourses() {
  try {
    const res = await fetchWithTimeout(`${BRIDGE_BASE_URL}/api/courses`, {}, 2200);
    if (!res.ok) return { ok: false, courses: [] };
    const data = await res.json();
    return { ok: true, courses: Array.isArray(data.courses) ? data.courses : [] };
  } catch {
    return { ok: false, courses: [] };
  }
}

async function sendClipToDesktop(payload) {
  try {
    const res = await fetchWithTimeout(
      `${BRIDGE_BASE_URL}/api/add-video`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      4500
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      flashBadge('!', '#f59e0b');
      return { ok: false, error: data.error || `Desktop app returned HTTP ${res.status}` };
    }
    flashBadge('✓', '#14b8a6');
    return { ok: true, data };
  } catch {
    flashBadge('!', '#f59e0b');
    return {
      ok: false,
      offline: true,
      error: 'StudyTube Desktop is not running. Open the desktop app or click "Download Course JSON".',
    };
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') return false;

  if (message.type === 'GET_DESKTOP_STATUS') {
    getDesktopStatus().then(sendResponse);
    return true;
  }

  if (message.type === 'GET_DESKTOP_COURSES') {
    getDesktopCourses().then(sendResponse);
    return true;
  }

  if (message.type === 'SEND_TO_DESKTOP') {
    sendClipToDesktop(message.payload).then(sendResponse);
    return true;
  }

  if (message.type === 'DOWNLOAD_BACKUP_JSON') {
    try {
      const json = JSON.stringify(message.backup, null, 2);
      const dataUrl = 'data:application/json;charset=utf-8,' + encodeURIComponent(json);
      chrome.downloads.download(
        {
          url: dataUrl,
          filename: message.filename || 'studytube-course.json',
          saveAs: true,
        },
        (downloadId) => {
          if (chrome.runtime.lastError || !downloadId) {
            sendResponse({ ok: false, error: chrome.runtime.lastError?.message || 'Download failed.' });
          } else {
            flashBadge('✓', '#38bdf8');
            sendResponse({ ok: true, downloadId });
          }
        }
      );
    } catch (err) {
      sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Download failed.' });
    }
    return true;
  }

  return false;
});

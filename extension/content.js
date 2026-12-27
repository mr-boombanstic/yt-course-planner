(function () {
  'use strict';

  const Utils = globalThis.StudyTubeExtUtils;
  const BUTTON_ID = 'studytube-add-btn';
  let showInPageButton = true;
  let toastTimer = null;

  function showToast(text, isWarn) {
    let el = document.getElementById('studytube-yt-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'studytube-yt-toast';
      document.body.appendChild(el);
    }
    el.className = 'studytube-yt-toast' + (isWarn ? ' is-warn' : '');
    el.textContent = text;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.remove();
    }, 4200);
  }

  function extractJsonObjectAfter(text, marker) {
    const idx = text.indexOf(marker);
    if (idx === -1) return null;
    const start = text.indexOf('{', idx + marker.length);
    if (start === -1) return null;

    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(text.slice(start, i + 1));
          } catch {
            return null;
          }
        }
      }
    }
    return null;
  }

  function readPlayerDetailsFromScripts(expectedVideoId) {
    const scripts = document.querySelectorAll('script');
    for (const s of scripts) {
      const txt = s.textContent || '';
      if (!txt.includes('ytInitialPlayerResponse')) continue;
      const obj =
        extractJsonObjectAfter(txt, 'var ytInitialPlayerResponse = ') ||
        extractJsonObjectAfter(txt, 'window["ytInitialPlayerResponse"] = ') ||
        extractJsonObjectAfter(txt, 'ytInitialPlayerResponse = ');
      if (obj && obj.videoDetails && obj.videoDetails.videoId === expectedVideoId) {
        return obj.videoDetails;
      }
    }
    return null;
  }

  function getVideoInfo() {
    const youtubeId = Utils.parseVideoIdFromUrl(window.location.href);
    if (!youtubeId) return null;

    const playerDetails = readPlayerDetailsFromScripts(youtubeId);
    const videoEl = document.querySelector('video.html5-main-video') || document.querySelector('video');

    const domTitle =
      document.querySelector('h1.ytd-watch-metadata yt-formatted-string')?.textContent?.trim() ||
      document.querySelector('#title h1 yt-formatted-string')?.textContent?.trim() ||
      document.querySelector('meta[name="title"]')?.getAttribute('content')?.trim() ||
      document.title.replace(/\s*-\s*YouTube\s*$/i, '').trim();

    const domChannel =
      document.querySelector('#owner #channel-name a')?.textContent?.trim() ||
      document.querySelector('ytd-video-owner-renderer ytd-channel-name a')?.textContent?.trim() ||
      document.querySelector('link[itemprop="name"]')?.getAttribute('content')?.trim() ||
      '';

    const domDesc =
      document.querySelector('#description-inline-expander yt-attributed-string')?.textContent?.trim() ||
      document.querySelector('ytd-text-inline-expander#description-inline-expander')?.textContent?.trim() ||
      '';

    const metaDuration = document.querySelector('meta[itemprop="duration"]')?.getAttribute('content') || '';
    const elDuration = videoEl && Number.isFinite(videoEl.duration) && videoEl.duration > 0 ? Math.floor(videoEl.duration) : 0;
    const scriptDuration = playerDetails && playerDetails.lengthSeconds ? Number(playerDetails.lengthSeconds) : 0;
    const durationSec = elDuration || scriptDuration || Utils.parseIsoDuration(metaDuration) || 0;

    const currentTimeSec = videoEl && Number.isFinite(videoEl.currentTime) ? Math.floor(videoEl.currentTime) : 0;

    const title = (playerDetails && playerDetails.title) || domTitle || 'YouTube Video';
    const channelTitle = (playerDetails && playerDetails.author) || domChannel || '';
    const description = (playerDetails && playerDetails.shortDescription) || domDesc || '';
    const chapters = Utils.parseChaptersFromDescription(description, durationSec);

    return {
      youtubeId,
      url: 'https://www.youtube.com/watch?v=' + youtubeId,
      title,
      channelTitle,
      thumbnailUrl: 'https://i.ytimg.com/vi/' + youtubeId + '/hqdefault.jpg',
      durationSec,
      currentTimeSec,
      description,
      chaptersFound: chapters.length,
    };
  }

  function createButtonElement() {
    const btn = document.createElement('button');
    btn.id = BUTTON_ID;
    btn.type = 'button';
    btn.className = 'studytube-yt-btn';
    btn.title = 'Send this video to StudyTube Desktop';
    btn.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>' +
      '<path d="M12 7v6"/><path d="M9 10h6"/>' +
      '</svg><span>StudyTube</span>';

    btn.addEventListener('click', () => {
      if (btn.classList.contains('is-sending')) return;
      const info = getVideoInfo();
      if (!info) {
        showToast('Open a YouTube watch page first.', true);
        return;
      }
      const label = btn.querySelector('span');
      btn.classList.add('is-sending');
      if (label) label.textContent = 'Sending...';

      chrome.runtime.sendMessage(
        {
          type: 'SEND_TO_DESKTOP',
          payload: {
            youtubeId: info.youtubeId,
            url: info.url,
            title: info.title,
            channelTitle: info.channelTitle,
            thumbnailUrl: info.thumbnailUrl,
            durationSec: info.durationSec,
            currentTimeSec: 0,
            description: info.description,
            targetMode: 'new-course',
            newCourseTitle: info.title,
          },
        },
        (res) => {
          btn.classList.remove('is-sending');
          if (chrome.runtime.lastError || !res || !res.ok) {
            btn.classList.add('is-offline');
            if (label) label.textContent = 'Open app';
            showToast(
              (res && res.error) ||
                'StudyTube Desktop is closed. Open it or click the StudyTube extension icon to download Course JSON.',
              true
            );
            setTimeout(() => {
              btn.classList.remove('is-offline');
              if (label) label.textContent = 'StudyTube';
            }, 3500);
            return;
          }

          btn.classList.add('is-done');
          if (label) label.textContent = 'Added ✓';
          showToast(`Sent "${info.title}" to StudyTube Desktop. It will fetch description/transcript automatically.`);
          setTimeout(() => {
            btn.classList.remove('is-done');
            if (label) label.textContent = 'StudyTube';
          }, 3000);
        }
      );
    });

    return btn;
  }

  function removeButton() {
    const existing = document.getElementById(BUTTON_ID);
    if (existing) existing.remove();
  }

  function ensureButtonInjected() {
    if (!showInPageButton) {
      removeButton();
      return;
    }
    const videoId = Utils.parseVideoIdFromUrl(window.location.href);
    if (!videoId || !window.location.pathname.startsWith('/watch')) {
      removeButton();
      return;
    }
    if (document.getElementById(BUTTON_ID)) return;

    const container =
      document.querySelector('#actions #top-level-buttons-computed') ||
      document.querySelector('#actions ytd-menu-renderer #top-level-buttons-computed') ||
      document.querySelector('ytd-watch-metadata #actions-inner #top-level-buttons-computed') ||
      document.querySelector('ytd-watch-metadata #actions');

    if (container) {
      container.appendChild(createButtonElement());
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message && message.type === 'GET_VIDEO_INFO') {
      sendResponse({ video: getVideoInfo() });
      return true;
    }
    return false;
  });

  chrome.storage.local.get({ showInPageButton: true }, (items) => {
    showInPageButton = items.showInPageButton !== false;
    ensureButtonInjected();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.showInPageButton) {
      showInPageButton = changes.showInPageButton.newValue !== false;
      ensureButtonInjected();
    }
  });

  window.addEventListener('yt-navigate-finish', () => {
    removeButton();
    setTimeout(ensureButtonInjected, 500);
    setTimeout(ensureButtonInjected, 1400);
  });

  let debounce = null;
  const observer = new MutationObserver(() => {
    if (!window.location.pathname.startsWith('/watch')) return;
    if (document.getElementById(BUTTON_ID)) return;
    if (debounce) return;
    debounce = setTimeout(() => {
      debounce = null;
      ensureButtonInjected();
    }, 600);
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
})();

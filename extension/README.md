# StudyTube Chrome Extension (Manifest V3)

Send any playing YouTube video straight into **StudyTube Desktop** (Windows / Linux) — or export it as a **StudyTube Course JSON** file when the desktop app is closed or when using the web app.

- **No cloud, no hosting, no API keys required.**
- **No continuous background sync.** You simply add the video when you want, StudyTube fetches the title/description/transcript and builds chapters, and you continue studying inside StudyTube.
- **Completely separate from Android.** Does not affect the Android APK in any way.

## How to install (takes ~20 seconds)

Works on **Google Chrome**, **Microsoft Edge**, **Brave**, **Opera**, and **Vivaldi**.

1. Download and extract `StudyTube-chrome-extension.zip` (or use the `extension/` folder directly from this repository).
2. Open your browser's extensions page:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
   - Brave: `brave://extensions`
3. Turn on **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the extracted `extension` folder (the folder containing `manifest.json`).
5. *(Optional)* Click the puzzle icon in your browser toolbar and **pin** StudyTube for one-click access.

## How to use

1. Open any YouTube video.
2. Either:
   - Click the **StudyTube** button right below the video player (instant 1-click add to a new course on StudyTube Desktop), **or**
   - Click the **StudyTube extension icon** in the toolbar to choose **New course** or **Existing course**, optionally check **Start from current time**, and click **Send to StudyTube Desktop**.
3. StudyTube Desktop automatically receives the video, fetches the full **description & transcript** (via `yt-dlp` if installed, or native HTTP), creates topic-aware chapters, and saves it to your course list.
4. If StudyTube Desktop is closed, click **Download Course JSON** in the popup and import it anytime via **StudyTube → Settings → Import JSON**.

## Privacy & Security

- The extension only communicates with `https://www.youtube.com/*` (to read the active video you clicked) and `http://127.0.0.1:43821/*` (strictly local loopback on your own computer).
- Random websites cannot send commands to StudyTube Desktop's local receiver; only browser extension origins (`chrome-extension://` / `moz-extension://`) are accepted.

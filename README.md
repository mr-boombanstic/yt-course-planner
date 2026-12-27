# StudyTube

**StudyTube** is a cross-platform, local-first YouTube course planner built for **Web (PWA), Windows, Linux, and Android**.

It solves the three biggest problems when learning from long YouTube videos:
1. **Never lose your place** — Exact timestamp auto-save, a *Continue Studying* hub showing days since last watched, a *Welcome Back* recap banner with one-click **-30s / -2m rewind**, and optional *"Where I stopped"* pause notes.
2. **Beat long-video boredom** — Paste YouTube description timestamps or auto-split marathon videos into bite-sized focus chunks (default 12 min), paired with a built-in **Pomodoro timer**, **active-recall check-in prompts**, **playback speed ETA & time-saved readout**, and subtle streaks/milestones.
3. **Smart Time-Budget Session Planner** — Tell StudyTube how much time you have (e.g., `60 min` across 3 videos) and switch between **Complete Chapters (Best Fit)**, **Priority / Deadline First**, or **Balanced Mix** — then launch a **Guided Session Queue** that auto-advances across planned portions.

## Features
- **Course Hierarchy**: `Courses → Modules → Videos → Chapters/Chunks` with drag-and-drop reordering, priority levels, tags, target deadlines, and daily study-pace calculator.
- **Zero-Key YouTube Parser + Auto-Fetch (`yt-dlp` / Native)**:
  - **Windows & Linux (Tauri)**: Built-in Rust command automatically runs your local `yt-dlp` (when installed) and falls back to native CORS-free HTTP extraction to pull exact titles, durations, descriptions, creator chapters, and transcripts.
  - **Android (Capacitor)**: Uses native Android HTTP (`CapacitorHttp`) to pull video descriptions and caption transcripts directly on the phone.
  - **Web / PWA**: Optional local helper script (`python3 scripts/transcript-server.py`, powered by `yt-dlp`) configurable in *Settings → Local yt-dlp Helper URL*, plus zero-setup description/transcript pasting.
- **Optional YouTube Data API v3 Key**: Configure locally in *Settings* for full playlist imports, exact durations, and automatic chapter extraction.
- **Timestamped Markdown Notes**: Notes, bookmarks, active-recall takeaways, and *Revisit later* confusion flags with code blocks and global `⌘K` / `Ctrl+K` search.
- **Local-First + Zero-Server Sharing**: Persisted in `IndexedDB` (`Dexie`) behind a pluggable `SyncProvider` interface (`src/lib/sync.ts`). Export/import full backups or single courses as `.json` (with optional progress stripping) or shareable URL-fragment links (`#import=...`).
- **Dark-First Studio UI**: Calm obsidian/slate theme with sky/teal accents and a light-mode toggle.

## Local Development

```bash
npm install
npm run dev        # Web dev server at http://localhost:5173
npm test           # Run Vitest unit tests
npm run typecheck  # Strict TypeScript check
npm run build      # Production build to dist/
```

## Cross-Platform Builds

### Web / PWA
Deploy `dist/` to any static host (Cloudflare Pages, Vercel, Netlify, GitHub Pages). The app registers `public/sw.js` and `public/manifest.webmanifest` for installability and offline shell access.

### Windows & Linux (Tauri v2)
```bash
# Requires Rust toolchain + WebKitGTK on Linux
npm run tauri:dev
npm run tauri:build
```

### Android (Capacitor)
```bash
npm run build
npm run cap:add:android   # Run once to generate the native Android project
npm run cap:sync          # Copy dist/ into android/
npm run cap:open:android  # Open in Android Studio or build via ./gradlew assembleDebug
```
`capacitor.config.ts` sets `androidScheme: 'https'` for improved YouTube embed compatibility.

### Automated CI Installers
Push to `main` or trigger **Actions → Build StudyTube** to automatically generate:
- `studytube-web-dist` (static PWA bundle)
- `studytube-linux` (`.AppImage`, `.deb`)
- `studytube-windows` (`.msi`, `.exe`)
- `studytube-android-apk` (`app-debug.apk`)

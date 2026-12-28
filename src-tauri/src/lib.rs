use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::State;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RawFetchedChapter {
    pub title: String,
    pub start_sec: i64,
    pub end_sec: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FetchedYouTubeIntel {
    pub youtube_id: String,
    pub title: Option<String>,
    pub channel_title: Option<String>,
    pub duration_sec: Option<i64>,
    pub description: Option<String>,
    pub chapters: Vec<RawFetchedChapter>,
    pub transcript: Option<String>,
    pub transcript_lang: Option<String>,
    pub source: String,
    pub warning: Option<String>,
}

fn is_valid_video_id(id: &str) -> bool {
    id.len() == 11
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

fn format_timestamp(sec: i64) -> String {
    let total = sec.max(0);
    let h = total / 3600;
    let m = (total % 3600) / 60;
    let s = total % 60;
    if h > 0 {
        format!("{}:{:02}:{:02}", h, m, s)
    } else {
        format!("{}:{:02}", m, s)
    }
}

fn apply_no_window(cmd: &mut Command) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    #[cfg(not(target_os = "windows"))]
    let _ = cmd;
}

fn detect_yt_dlp() -> Option<(&'static str, Vec<&'static str>)> {
    let candidates: [(&str, Vec<&str>); 3] = [
        ("yt-dlp", vec![]),
        ("python3", vec!["-m", "yt_dlp"]),
        ("python", vec!["-m", "yt_dlp"]),
    ];
    for (bin, prefix) in candidates {
        let mut cmd = Command::new(bin);
        for arg in &prefix {
            cmd.arg(arg);
        }
        cmd.arg("--version");
        apply_no_window(&mut cmd);
        if let Ok(output) = cmd.output() {
            if output.status.success() {
                return Some((bin, prefix));
            }
        }
    }
    None
}

fn make_temp_dir(video_id: &str) -> Result<PathBuf, String> {
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!("studytube_{}_{}", video_id, ts));
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create temp dir: {}", e))?;
    Ok(dir)
}

fn fetch_via_yt_dlp(video_id: &str) -> Result<FetchedYouTubeIntel, String> {
    let (bin, prefix) = detect_yt_dlp().ok_or_else(|| "yt-dlp not found".to_string())?;
    let tmp_dir = make_temp_dir(video_id)?;
    let out_tmpl = tmp_dir.join("sub").to_string_lossy().to_string();
    let url = format!("https://www.youtube.com/watch?v={}", video_id);

    let mut cmd = Command::new(bin);
    for arg in prefix {
        cmd.arg(arg);
    }
    cmd.args([
        "--no-warnings",
        "--skip-download",
        "--no-playlist",
        "--print-json",
        "--write-sub",
        "--write-auto-sub",
        "--sub-langs",
        "en.*,en",
        "--sub-format",
        "vtt",
        "-o",
        &out_tmpl,
        &url,
    ]);
    apply_no_window(&mut cmd);

    let output = cmd
        .output()
        .map_err(|e| format!("Failed to run yt-dlp: {}", e))?;

    let result = (|| -> Result<FetchedYouTubeIntel, String> {
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!("yt-dlp error: {}", stderr.trim()));
        }
        let stdout = String::from_utf8_lossy(&output.stdout);
        let json_line = stdout
            .lines()
            .rev()
            .find(|l| l.trim_start().starts_with('{'))
            .ok_or_else(|| "yt-dlp returned no JSON metadata".to_string())?;
        let meta: Value = serde_json::from_str(json_line)
            .map_err(|e| format!("Failed to parse yt-dlp JSON: {}", e))?;

        let mut vtt_paths: Vec<PathBuf> = fs::read_dir(&tmp_dir)
            .ok()
            .into_iter()
            .flatten()
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.extension().and_then(|s| s.to_str()) == Some("vtt"))
            .collect();
        vtt_paths.sort();

        let mut transcript: Option<String> = None;
        let mut transcript_lang: Option<String> = None;
        if let Some(first_vtt) = vtt_paths.first() {
            if let Ok(content) = fs::read_to_string(first_vtt) {
                if !content.trim().is_empty() {
                    transcript = Some(content);
                    if let Some(name) = first_vtt.file_name().and_then(|s| s.to_str()) {
                        let parts: Vec<&str> = name.split('.').collect();
                        if parts.len() >= 3 {
                            transcript_lang = Some(parts[parts.len() - 2].to_string());
                        }
                    }
                }
            }
        }

        let chapters: Vec<RawFetchedChapter> = meta
            .get("chapters")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|c| {
                        let title = c.get("title")?.as_str()?.trim().to_string();
                        if title.is_empty() {
                            return None;
                        }
                        let start_sec = c.get("start_time").and_then(|v| v.as_f64()).unwrap_or(0.0) as i64;
                        let end_sec = c.get("end_time").and_then(|v| v.as_f64()).unwrap_or(0.0) as i64;
                        Some(RawFetchedChapter {
                            title,
                            start_sec,
                            end_sec,
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();

        let warning = if transcript.is_none() {
            Some("No English captions/subtitles found via yt-dlp.".to_string())
        } else {
            None
        };

        Ok(FetchedYouTubeIntel {
            youtube_id: video_id.to_string(),
            title: meta.get("title").and_then(|v| v.as_str()).map(|s| s.to_string()),
            channel_title: meta
                .get("uploader")
                .or_else(|| meta.get("channel"))
                .and_then(|v| v.as_str())
                .map(|s| s.to_string()),
            duration_sec: meta.get("duration").and_then(|v| v.as_f64()).map(|d| d as i64),
            description: meta.get("description").and_then(|v| v.as_str()).map(|s| s.to_string()),
            chapters,
            transcript,
            transcript_lang,
            source: "yt-dlp".to_string(),
            warning,
        })
    })();

    let _ = fs::remove_dir_all(&tmp_dir);
    result
}

fn extract_player_response(html: &str) -> Option<Value> {
    let markers = [
        "var ytInitialPlayerResponse = ",
        "window[\"ytInitialPlayerResponse\"] = ",
        "ytInitialPlayerResponse = ",
    ];
    for marker in markers {
        let Some(idx) = html.find(marker) else { continue };
        let rest = &html[idx + marker.len()..];
        let Some(brace_offset) = rest.find('{') else { continue };
        let slice = &rest[brace_offset..];

        let mut depth: i32 = 0;
        let mut in_string = false;
        let mut escaped = false;
        let mut end_byte: Option<usize> = None;

        for (i, ch) in slice.char_indices() {
            if in_string {
                if escaped {
                    escaped = false;
                } else if ch == '\\' {
                    escaped = true;
                } else if ch == '"' {
                    in_string = false;
                }
                continue;
            }
            if ch == '"' {
                in_string = true;
            } else if ch == '{' {
                depth += 1;
            } else if ch == '}' {
                depth -= 1;
                if depth == 0 {
                    end_byte = Some(i + ch.len_utf8());
                    break;
                }
            }
        }

        if let Some(end) = end_byte {
            if let Ok(val) = serde_json::from_str::<Value>(&slice[..end]) {
                return Some(val);
            }
        }
    }
    None
}

fn parse_json3_transcript(val: &Value) -> String {
    let mut lines = Vec::new();
    if let Some(events) = val.get("events").and_then(|v| v.as_array()) {
        for ev in events {
            let Some(segs) = ev.get("segs").and_then(|v| v.as_array()) else {
                continue;
            };
            let mut text = String::new();
            for s in segs {
                if let Some(u) = s.get("utf8").and_then(|v| v.as_str()) {
                    text.push_str(u);
                }
            }
            let cleaned = text.split_whitespace().collect::<Vec<_>>().join(" ");
            if !cleaned.is_empty() {
                let start_ms = ev.get("tStartMs").and_then(|v| v.as_i64()).unwrap_or(0);
                lines.push(format!("{} {}", format_timestamp(start_ms / 1000), cleaned));
            }
        }
    }
    lines.join("\n")
}

fn pick_best_caption_track(tracks: &[Value]) -> Option<&Value> {
    let is_en = |t: &&Value| {
        t.get("languageCode")
            .and_then(|v| v.as_str())
            .map(|c| c.to_ascii_lowercase().starts_with("en"))
            .unwrap_or(false)
    };
    let is_manual = |t: &&Value| t.get("kind").and_then(|v| v.as_str()) != Some("asr");

    tracks
        .iter()
        .find(|t| is_en(t) && is_manual(t))
        .or_else(|| tracks.iter().find(|t| is_en(t)))
        .or_else(|| tracks.iter().find(|t| is_manual(t)))
        .or_else(|| tracks.first())
}

fn fetch_via_native_http(video_id: &str) -> Result<FetchedYouTubeIntel, String> {
    let client = reqwest::blocking::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36")
        .build()
        .map_err(|e| format!("HTTP client error: {}", e))?;

    let url = format!("https://www.youtube.com/watch?v={}&hl=en", video_id);
    let html = client
        .get(&url)
        .header("Accept-Language", "en-US,en;q=0.9")
        .send()
        .map_err(|e| format!("Request to YouTube failed: {}", e))?
        .text()
        .map_err(|e| format!("Failed reading YouTube HTML: {}", e))?;

    let player = extract_player_response(&html)
        .ok_or_else(|| "Could not find video player metadata in YouTube page.".to_string())?;

    let details = player.get("videoDetails").unwrap_or(&Value::Null);
    let tracks = player
        .pointer("/captions/playerCaptionsTracklistRenderer/captionTracks")
        .and_then(|v| v.as_array())
        .map(|v| v.as_slice())
        .unwrap_or(&[]);

    let mut transcript: Option<String> = None;
    let mut transcript_lang: Option<String> = None;
    let mut warning: Option<String> = None;

    if let Some(track) = pick_best_caption_track(tracks) {
        transcript_lang = track
            .get("languageCode")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        if let Some(base_url) = track.get("baseUrl").and_then(|v| v.as_str()) {
            let cap_url = if base_url.contains("fmt=") {
                base_url.to_string()
            } else {
                format!("{}&fmt=json3", base_url)
            };
            if let Ok(resp) = client.get(&cap_url).send() {
                if let Ok(json_val) = resp.json::<Value>() {
                    let parsed = parse_json3_transcript(&json_val);
                    if !parsed.is_empty() {
                        transcript = Some(parsed);
                    }
                }
            }
            if transcript.is_none() {
                warning = Some("Caption track found, but could not decode transcript. Install yt-dlp for best compatibility.".to_string());
            }
        }
    } else {
        warning = Some("No public captions/transcript available for this video.".to_string());
    }

    Ok(FetchedYouTubeIntel {
        youtube_id: video_id.to_string(),
        title: details.get("title").and_then(|v| v.as_str()).map(|s| s.to_string()),
        channel_title: details.get("author").and_then(|v| v.as_str()).map(|s| s.to_string()),
        duration_sec: details
            .get("lengthSeconds")
            .and_then(|v| v.as_str())
            .and_then(|s| s.parse::<i64>().ok()),
        description: details
            .get("shortDescription")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string()),
        chapters: Vec::new(),
        transcript,
        transcript_lang,
        source: "native-http".to_string(),
        warning,
    })
}

#[tauri::command]
async fn fetch_youtube_intel(video_id: String) -> Result<FetchedYouTubeIntel, String> {
    let trimmed = video_id.trim().to_string();
    if !is_valid_video_id(&trimmed) {
        return Err("Invalid YouTube video ID.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        // Try local yt-dlp first (most resilient against YouTube changes), then native Rust HTTP fallback.
        if let Ok(res) = fetch_via_yt_dlp(&trimmed) {
            return Ok(res);
        }
        fetch_via_native_http(&trimmed)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BridgeModuleSummary {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub video_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BridgeCourseSummary {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub video_count: usize,
    #[serde(default)]
    pub modules: Vec<BridgeModuleSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionClip {
    pub youtube_id: String,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub channel_title: Option<String>,
    #[serde(default)]
    pub thumbnail_url: Option<String>,
    #[serde(default)]
    pub duration_sec: Option<i64>,
    #[serde(default)]
    pub current_time_sec: Option<i64>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub target_mode: Option<String>,
    #[serde(default)]
    pub course_id: Option<String>,
    #[serde(default)]
    pub module_id: Option<String>,
    #[serde(default)]
    pub new_module_title: Option<String>,
    #[serde(default)]
    pub new_course_title: Option<String>,
}

#[derive(Clone, Default)]
pub struct ExtensionBridgeState {
    courses: Arc<Mutex<Vec<BridgeCourseSummary>>>,
    pending_clips: Arc<Mutex<Vec<ExtensionClip>>>,
}

const EXTENSION_BRIDGE_ADDR: &str = "127.0.0.1:43821";
const MAX_HEADER_BYTES: usize = 16 * 1024;
const MAX_BODY_BYTES: usize = 512 * 1024;
const MAX_PENDING_CLIPS: usize = 50;

fn is_allowed_origin(origin: Option<&str>) -> bool {
    match origin {
        None => true,
        Some(o) => {
            o.starts_with("chrome-extension://")
                || o.starts_with("moz-extension://")
                || o.starts_with("extension://")
        }
    }
}

fn write_http_response(stream: &mut TcpStream, status: &str, body: &str, origin: Option<&str>) {
    let allow_origin = origin
        .filter(|o| is_allowed_origin(Some(o)))
        .unwrap_or("*");
    let resp = format!(
        "HTTP/1.1 {}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: {}\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\nConnection: close\r\n\r\n{}",
        status,
        body.len(),
        allow_origin,
        body
    );
    let _ = stream.write_all(resp.as_bytes());
    let _ = stream.flush();
}

fn read_http_request(stream: &mut TcpStream) -> Option<(String, String, Option<String>, Vec<u8>)> {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));

    let mut buffer = Vec::with_capacity(4096);
    let mut temp = [0u8; 2048];
    let header_end = loop {
        if let Some(pos) = buffer.windows(4).position(|w| w == b"\r\n\r\n") {
            break pos;
        }
        if buffer.len() > MAX_HEADER_BYTES {
            return None;
        }
        match stream.read(&mut temp) {
            Ok(0) => return None,
            Ok(n) => buffer.extend_from_slice(&temp[..n]),
            Err(_) => return None,
        }
    };

    let header_text = String::from_utf8_lossy(&buffer[..header_end]).to_string();
    let mut lines = header_text.lines();
    let request_line = lines.next()?;
    let mut parts = request_line.split_whitespace();
    let method = parts.next()?.to_string();
    let path = parts.next()?.split('?').next().unwrap_or("/").to_string();

    let mut origin: Option<String> = None;
    let mut content_length: usize = 0;

    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            let key = k.trim().to_ascii_lowercase();
            let val = v.trim();
            if key == "origin" && !val.is_empty() {
                origin = Some(val.to_string());
            } else if key == "content-length" {
                content_length = val.parse::<usize>().unwrap_or(0);
            }
        }
    }

    if content_length > MAX_BODY_BYTES {
        return None;
    }

    let body_start = header_end + 4;
    let mut body = buffer[body_start..].to_vec();
    while body.len() < content_length {
        match stream.read(&mut temp) {
            Ok(0) => break,
            Ok(n) => {
                let remaining = content_length - body.len();
                body.extend_from_slice(&temp[..n.min(remaining)]);
            }
            Err(_) => break,
        }
    }
    body.truncate(content_length);

    Some((method, path, origin, body))
}

fn handle_bridge_connection(mut stream: TcpStream, state: &ExtensionBridgeState) {
    let Some((method, path, origin, body)) = read_http_request(&mut stream) else {
        return;
    };

    if !is_allowed_origin(origin.as_deref()) {
        write_http_response(
            &mut stream,
            "403 Forbidden",
            r#"{"ok":false,"error":"Origin not allowed. Use the StudyTube browser extension."}"#,
            None,
        );
        return;
    }

    if method == "OPTIONS" {
        write_http_response(&mut stream, "204 No Content", "", origin.as_deref());
        return;
    }

    match (method.as_str(), path.as_str()) {
        ("GET", "/api/status") => {
            let json = serde_json::json!({
                "ok": true,
                "app": "StudyTube",
                "version": env!("CARGO_PKG_VERSION"),
            })
            .to_string();
            write_http_response(&mut stream, "200 OK", &json, origin.as_deref());
        }
        ("GET", "/api/courses") => {
            let courses = state
                .courses
                .lock()
                .map(|g| g.clone())
                .unwrap_or_default();
            let json = serde_json::json!({
                "ok": true,
                "courses": courses,
            })
            .to_string();
            write_http_response(&mut stream, "200 OK", &json, origin.as_deref());
        }
        ("POST", "/api/add-video") => {
            let parsed = serde_json::from_slice::<ExtensionClip>(&body);
            let Ok(mut clip) = parsed else {
                write_http_response(
                    &mut stream,
                    "400 Bad Request",
                    r#"{"ok":false,"error":"Invalid JSON payload."}"#,
                    origin.as_deref(),
                );
                return;
            };

            clip.youtube_id = clip.youtube_id.trim().to_string();
            if !is_valid_video_id(&clip.youtube_id) {
                write_http_response(
                    &mut stream,
                    "400 Bad Request",
                    r#"{"ok":false,"error":"Invalid YouTube video ID."}"#,
                    origin.as_deref(),
                );
                return;
            }

            if let Ok(mut queue) = state.pending_clips.lock() {
                if queue.len() >= MAX_PENDING_CLIPS {
                    queue.remove(0);
                }
                queue.push(clip);
            }

            write_http_response(
                &mut stream,
                "200 OK",
                r#"{"ok":true,"queued":true}"#,
                origin.as_deref(),
            );
        }
        _ => {
            write_http_response(
                &mut stream,
                "404 Not Found",
                r#"{"ok":false,"error":"Not found."}"#,
                origin.as_deref(),
            );
        }
    }
}

fn spawn_extension_bridge(state: ExtensionBridgeState) {
    thread::spawn(move || {
        let listener = match TcpListener::bind(EXTENSION_BRIDGE_ADDR) {
            Ok(l) => l,
            Err(err) => {
                eprintln!(
                    "StudyTube extension bridge could not bind {}: {}",
                    EXTENSION_BRIDGE_ADDR, err
                );
                return;
            }
        };

        for stream in listener.incoming().flatten() {
            let st = state.clone();
            thread::spawn(move || handle_bridge_connection(stream, &st));
        }
    });
}

#[tauri::command]
fn update_extension_courses(
    state: State<'_, ExtensionBridgeState>,
    courses: Vec<BridgeCourseSummary>,
) -> Result<(), String> {
    if let Ok(mut guard) = state.courses.lock() {
        *guard = courses;
    }
    Ok(())
}

#[tauri::command]
fn drain_extension_clips(
    state: State<'_, ExtensionBridgeState>,
) -> Result<Vec<ExtensionClip>, String> {
    if let Ok(mut guard) = state.pending_clips.lock() {
        return Ok(guard.drain(..).collect());
    }
    Ok(Vec::new())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let bridge_state = ExtensionBridgeState::default();
    spawn_extension_bridge(bridge_state.clone());

    tauri::Builder::default()
        .manage(bridge_state)
        .invoke_handler(tauri::generate_handler![
            fetch_youtube_intel,
            update_extension_courses,
            drain_extension_clips
        ])
        .run(tauri::generate_context!())
        .expect("error while running StudyTube");
}

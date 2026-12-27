import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ExternalLink, Play } from 'lucide-react';
import { formatTimestamp } from '../lib/format';
import { getExternalYouTubeUrl } from '../lib/youtube';

interface YTPlayerInstance {
  getCurrentTime(): number;
  getDuration(): number;
  seekTo(seconds: number, allowSeekAhead?: boolean): void;
  setPlaybackRate(rate: number): void;
  playVideo(): void;
  pauseVideo(): void;
  getPlayerState(): number;
  destroy(): void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: HTMLElement | string,
        opts: {
          videoId: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (e: { target: YTPlayerInstance }) => void;
            onStateChange?: (e: { data: number }) => void;
            onError?: (e: { data: number }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState?: {
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

export interface YouTubePlayerHandle {
  seekTo: (sec: number) => void;
  pause: () => void;
  play: () => void;
  getCurrentTime: () => number;
  setPlaybackRate: (rate: number) => void;
}

interface Props {
  youtubeId: string;
  startSec: number;
  playbackRate: number;
  onTimeUpdate: (sec: number, durationSec?: number) => void;
  onStateChange?: (state: 'playing' | 'paused' | 'ended') => void;
  onEmbedError?: (code: number) => void;
}

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeIframeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[src*="youtube.com/iframe_api"]');
    const timeout = window.setTimeout(() => {
      reject(new Error('YouTube IFrame API timed out'));
    }, 9000);

    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeout);
      prev?.();
      resolve();
    };

    if (!existing) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error('Failed to load YouTube IFrame API'));
      };
      document.head.appendChild(tag);
    }
  });

  return ytApiPromise;
}

export const YouTubePlayer = React.forwardRef<YouTubePlayerHandle, Props>(
  ({ youtubeId, startSec, playbackRate, onTimeUpdate, onStateChange, onEmbedError }, ref) => {
    const mountRef = useRef<HTMLDivElement>(null);
    const playerRef = useRef<YTPlayerInstance | null>(null);
    const lastTimeRef = useRef<number>(startSec);
    const [embedBlocked, setEmbedBlocked] = useState(false);
    const [apiFailed, setApiFailed] = useState(false);

    useImperativeHandle(ref, () => ({
      seekTo: (sec: number) => {
        lastTimeRef.current = sec;
        try {
          playerRef.current?.seekTo(Math.max(0, sec), true);
        } catch {
          // ignore if player not ready
        }
      },
      pause: () => {
        try {
          playerRef.current?.pauseVideo();
        } catch {
          // ignore
        }
      },
      play: () => {
        try {
          playerRef.current?.playVideo();
        } catch {
          // ignore
        }
      },
      getCurrentTime: () => {
        try {
          return playerRef.current?.getCurrentTime() ?? lastTimeRef.current;
        } catch {
          return lastTimeRef.current;
        }
      },
      setPlaybackRate: (rate: number) => {
        try {
          playerRef.current?.setPlaybackRate(rate);
        } catch {
          // ignore
        }
      },
    }));

    useEffect(() => {
      let disposed = false;
      let pollId: number | undefined;
      setEmbedBlocked(false);
      setApiFailed(false);

      loadYouTubeIframeApi()
        .then(() => {
          if (disposed || !mountRef.current || !window.YT?.Player) return;
          mountRef.current.innerHTML = '';
          const host = document.createElement('div');
          mountRef.current.appendChild(host);

          const origin =
            window.location.protocol === 'http:' || window.location.protocol === 'https:'
              ? window.location.origin
              : undefined;

          const playerVars: Record<string, string | number> = {
            start: Math.max(0, Math.floor(startSec)),
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
          };
          if (origin) playerVars.origin = origin;

          playerRef.current = new window.YT.Player(host, {
            videoId: youtubeId,
            playerVars,
            events: {
              onReady: (e) => {
                if (disposed) return;
                try {
                  e.target.setPlaybackRate(playbackRate);
                } catch {
                  // ignore unsupported speed
                }
                pollId = window.setInterval(() => {
                  try {
                    const t = e.target.getCurrentTime();
                    const dur = e.target.getDuration();
                    if (Number.isFinite(t)) {
                      lastTimeRef.current = t;
                      onTimeUpdate(t, dur > 0 ? dur : undefined);
                    }
                  } catch {
                    // ignore transient error
                  }
                }, 1000);
              },
              onStateChange: (e) => {
                if (disposed) return;
                if (e.data === 1) onStateChange?.('playing');
                else if (e.data === 2) onStateChange?.('paused');
                else if (e.data === 0) onStateChange?.('ended');
              },
              onError: (e) => {
                if (disposed) return;
                // 101 / 150 / 153 indicate embedding disabled or origin restriction
                setEmbedBlocked(true);
                onEmbedError?.(e.data);
              },
            },
          });
        })
        .catch(() => {
          if (!disposed) setApiFailed(true);
        });

      return () => {
        disposed = true;
        if (pollId) window.clearInterval(pollId);
        try {
          playerRef.current?.destroy();
        } catch {
          // ignore
        }
        playerRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [youtubeId]);

    useEffect(() => {
      try {
        playerRef.current?.setPlaybackRate(playbackRate);
      } catch {
        // ignore
      }
    }, [playbackRate]);

    if (embedBlocked || apiFailed) {
      return (
        <div className="player-frame-box">
          <div className="player-fallback">
            <Play size={34} style={{ color: 'var(--accent)' }} />
            <h3 style={{ color: '#edf1f7' }}>
              {embedBlocked
                ? 'This video restricts embedded playback'
                : 'YouTube player could not load (offline or blocked)'}
            </h3>
            <p style={{ color: '#98a4b8', maxWidth: 420, fontSize: 13.5 }}>
              Open it directly in YouTube right at your saved timestamp ({formatTimestamp(startSec)}), then use the checkpoint controls below to track progress, notes, and chunks.
            </p>
            <a
              className="btn btn-primary"
              href={getExternalYouTubeUrl(youtubeId, startSec)}
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLink size={15} />
              Open in YouTube at {formatTimestamp(startSec)}
            </a>
          </div>
        </div>
      );
    }

    return (
      <div className="player-frame-box">
        <div ref={mountRef} />
      </div>
    );
  }
);

YouTubePlayer.displayName = 'YouTubePlayer';

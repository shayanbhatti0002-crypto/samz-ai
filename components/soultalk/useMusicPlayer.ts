"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<any> | null = null;
function loadYouTubeApi(): Promise<any> {
  if (typeof window === "undefined") return Promise.reject(new Error("no window"));
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!apiPromise) {
    apiPromise = new Promise((resolve, reject) => {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prev?.();
        resolve(window.YT);
      };
      const s = document.createElement("script");
      s.src = "https://www.youtube.com/iframe_api";
      s.onerror = () => {
        apiPromise = null;
        reject(new Error("YouTube player could not be loaded"));
      };
      document.head.appendChild(s);
    });
  }
  return apiPromise;
}

export type MusicStatus = "idle" | "searching" | "loading" | "playing" | "paused";

export interface SongHit {
  id: string;
  title: string;
}
export interface SongSearch {
  query: string;
  results: SongHit[];
  preview: { url: string; title: string } | null;
}

export interface MusicPlayer {
  status: MusicStatus;
  title: string;
  /** True from the moment a song is requested until it is stopped. */
  active: boolean;
  /** Search YouTube for `query` and play the first video that can be embedded. Resolves to the title, or null when nothing played. */
  play: (query: string, found?: SongSearch, hit?: SongHit) => Promise<string | null>;
  /** Look up song options (no playback), so the person can choose which one to play. */
  find: (query: string) => Promise<SongSearch>;
  /** Skip to the next song (or replay the one after it in history). Resolves to the title, or null. */
  next: () => Promise<string | null>;
  /** Go back to the song before this one (or restart the current one when it is the first). */
  prev: () => Promise<string | null>;
  stop: () => void;
  /** Jump forward (positive) or back (negative) in the song that is playing. False when nothing can be moved. */
  seek: (seconds: number) => boolean;
  /** Where the (hidden) player lives; render this once. */
  mountRef: RefObject<HTMLDivElement | null>;
}

/** Plays YouTube audio through a hidden player. The picture is never shown: SAMZ only plays the sound. */
export function useMusicPlayer(onChange?: (playing: boolean) => void): MusicPlayer {
  const [status, setStatus] = useState<MusicStatus>("idle");
  const [title, setTitle] = useState("");
  const mountRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<any>(null);
  const tokenRef = useRef(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const cbRef = useRef(onChange);
  cbRef.current = onChange;

  const setPlaying = useCallback((s: MusicStatus) => {
    setStatus(s);
    cbRef.current?.(s === "playing" || s === "loading" || s === "searching");
  }, []);

  const destroy = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
    try {
      playerRef.current?.destroy?.();
    } catch {
      /* already gone */
    }
    playerRef.current = null;
    if (mountRef.current) mountRef.current.innerHTML = "";
  }, []);

  const stop = useCallback(() => {
    tokenRef.current++;
    try {
      playerRef.current?.stopVideo?.();
    } catch {
      /* ignore */
    }
    destroy();
    setTitle("");
    setPlaying("idle");
  }, [destroy, setPlaying]);

  useEffect(() => () => {
    tokenRef.current++;
    destroy();
  }, [destroy]);

  /** Starts one video and resolves true when it is really playing, false when YouTube refuses it (embedding off, removed ...). */
  const startVideo = useCallback(
    (YT: any, id: string, token: number) =>
      new Promise<boolean>((resolve) => {
        destroy();
        const host = document.createElement("div");
        mountRef.current?.appendChild(host);
        let settled = false;
        const done = (ok: boolean) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(ok);
          }
        };
        const timer = setTimeout(() => done(false), 12000);
        playerRef.current = new YT.Player(host, {
          width: "200",
          height: "200",
          videoId: id,
          playerVars: { autoplay: 1, controls: 0, playsinline: 1, rel: 0, modestbranding: 1 },
          events: {
            onReady: (e: any) => {
              if (token !== tokenRef.current) return done(false);
              try {
                e.target.setVolume(100);
                e.target.playVideo();
              } catch {
                /* the state change below decides */
              }
            },
            onStateChange: (e: any) => {
              if (token !== tokenRef.current) return;
              if (e.data === YT.PlayerState.PLAYING) {
                setPlaying("playing");
                done(true);
              } else if (e.data === YT.PlayerState.PAUSED) setPlaying("paused");
              else if (e.data === YT.PlayerState.ENDED) {
                setTitle("");
                setPlaying("idle");
              }
            },
            onError: () => done(false),
          },
        });
      }),
    [destroy, setPlaying],
  );

  // every song that was played, in order, with the search results it came from: this is what next / previous walk through
  const historyRef = useRef<Array<{ hit: SongHit; query: string; list: SongHit[] }>>([]);
  const cursorRef = useRef(-1);

  /** Plays history[cursor]; if YouTube refuses it, the songs after it in its list are tried. */
  const beginEntry = useCallback(
    async (idx: number): Promise<string | null> => {
      const entry = historyRef.current[idx];
      if (!entry) return null;
      const token = ++tokenRef.current;
      setTitle("");
      setPlaying("loading");
      const YT = await loadYouTubeApi().catch(() => null);
      if (!YT || token !== tokenRef.current) return null;
      const at = entry.list.findIndex((h) => h.id === entry.hit.id);
      const order = [entry.hit, ...entry.list.slice(at + 1)];
      for (const hit of order) {
        if (await startVideo(YT, hit.id, token)) {
          if (token !== tokenRef.current) return null;
          entry.hit = hit;
          setTitle(hit.title);
          return hit.title;
        }
        if (token !== tokenRef.current) return null;
      }
      destroy();
      setPlaying("idle");
      return null;
    },
    [destroy, setPlaying, startVideo],
  );

  const next = useCallback(async (): Promise<string | null> => {
    const hist = historyRef.current;
    if (cursorRef.current < hist.length - 1) {
      cursorRef.current++;
      return beginEntry(cursorRef.current);
    }
    const cur = hist[cursorRef.current];
    if (!cur) return null;
    const played = new Set(hist.map((h) => h.hit.id));
    let list = cur.list;
    let candidate = list[list.findIndex((h) => h.id === cur.hit.id) + 1];
    if (!candidate || played.has(candidate.id)) {
      // this search ran out: look for more songs like it
      try {
        const j = (await fetch(`/api/music/search?q=${encodeURIComponent(`${cur.query} playlist`)}`).then((r) => r.json())) as { results?: SongHit[] };
        list = (j.results ?? []).filter((h) => !played.has(h.id));
      } catch {
        list = [];
      }
      candidate = list[0];
    }
    if (!candidate) return null;
    hist.push({ hit: candidate, query: cur.query, list });
    cursorRef.current = hist.length - 1;
    return beginEntry(cursorRef.current);
  }, [beginEntry]);

  const prev = useCallback(async (): Promise<string | null> => {
    if (cursorRef.current > 0) {
      cursorRef.current--;
      return beginEntry(cursorRef.current);
    }
    try {
      playerRef.current?.seekTo?.(0, true); // first song: just start it again
      playerRef.current?.playVideo?.();
      return historyRef.current[0]?.hit.title ?? null;
    } catch {
      return null;
    }
  }, [beginEntry]);

  const find = useCallback(async (query: string): Promise<SongSearch> => {
    try {
      const j = (await fetch(`/api/music/search?q=${encodeURIComponent(query)}`).then((r) => r.json())) as { results?: SongHit[]; preview?: { url: string; title: string } | null };
      return { query, results: (j.results ?? []).slice(0, 4), preview: j.preview ?? null };
    } catch {
      return { query, results: [], preview: null };
    }
  }, []);

  const play = useCallback(
    async (query: string, known?: SongSearch, chosen?: SongHit) => {
      const token = ++tokenRef.current;
      setTitle("");
      setPlaying("searching");
      try {
        const [YT, found] = await Promise.all([
          loadYouTubeApi().catch(() => null),
          known
            ? Promise.resolve(known as { results?: SongHit[]; preview?: { url: string; title: string } | null })
            : fetch(`/api/music/search?q=${encodeURIComponent(query)}`).then((r) => r.json() as Promise<{ results?: SongHit[]; preview?: { url: string; title: string } | null }>),
        ]);
        if (token !== tokenRef.current) return null;
        setPlaying("loading");
        // a chosen song is tried first; the other results stay as backups
        const ordered = chosen ? [chosen, ...(found.results ?? []).filter((h) => h.id !== chosen.id)] : (found.results ?? []);
        for (const hit of YT ? ordered : []) {
          if (await startVideo(YT, hit.id, token)) {
            if (token !== tokenRef.current) return null;
            setTitle(hit.title);
            historyRef.current = [...historyRef.current.slice(0, cursorRef.current + 1), { hit, query, list: ordered }];
            cursorRef.current = historyRef.current.length - 1;
            return hit.title;
          }
          if (token !== tokenRef.current) return null;
        }
        // YouTube would not play any result: use the 30-second preview of the song instead
        if (found.preview?.url) {
          destroy();
          const a = new Audio(found.preview.url);
          audioRef.current = a;
          a.onended = () => {
            if (token === tokenRef.current) {
              setTitle("");
              setPlaying("idle");
            }
          };
          await a.play();
          if (token !== tokenRef.current) return null;
          setPlaying("playing");
          setTitle(`${found.preview.title} (30 sec preview)`);
          return found.preview.title;
        }
      } catch {
        /* falls through to "nothing played" */
      }
      if (token === tokenRef.current) {
        destroy();
        setPlaying("idle");
      }
      return null;
    },
    [destroy, setPlaying, startVideo],
  );

  const seek = useCallback((seconds: number): boolean => {
    const clamp = (t: number, duration: number) => Math.max(0, duration > 1 ? Math.min(duration - 1, t) : t);
    const a = audioRef.current;
    if (a) {
      a.currentTime = clamp(a.currentTime + seconds, a.duration || 0);
      return true;
    }
    const p = playerRef.current;
    if (!p?.getCurrentTime || !p?.seekTo) return false;
    try {
      p.seekTo(clamp(p.getCurrentTime() + seconds, p.getDuration?.() || 0), true);
      return true;
    } catch {
      return false;
    }
  }, []);

  return { status, title, active: status !== "idle", play, find, next, prev, stop, seek, mountRef };
}

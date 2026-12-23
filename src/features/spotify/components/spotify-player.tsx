"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2, Maximize2, Music, Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { cn } from "@/lib/utils";
import { useUI } from "@/stores/ui";
import { pickImage, spotify, SpotifyError } from "../api";
import { playAnywhere } from "../play";
import {
  useIsFree,
  useLocalAction,
  useLocalArtwork,
  useLocalSeek,
  useLocalSession,
  useLocalSupported,
  usePlayback,
  usePlayerDisplay,
  useSpotifyAction,
  useSpotifyMe,
  useSpotifyStatus,
} from "../hooks";

export function SpotifyLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn("size-4 shrink-0", className)} fill="#1DB954">
      <path d="M12 0a12 12 0 1 0 0 24 12 12 0 0 0 0-24Zm5.5 17.3a.75.75 0 0 1-1 .25c-2.86-1.75-6.46-2.15-10.7-1.18a.75.75 0 1 1-.33-1.46c4.64-1.06 8.62-.6 11.8 1.35.36.22.47.69.25 1.04Zm1.47-3.27a.94.94 0 0 1-1.29.31c-3.27-2.01-8.26-2.6-12.13-1.42a.94.94 0 1 1-.55-1.8c4.42-1.34 9.92-.69 13.66 1.62.44.27.58.85.31 1.29Zm.13-3.4C15.18 8.3 8.73 8.08 5 9.21a1.13 1.13 0 1 1-.66-2.16c4.28-1.3 11.4-1.05 15.9 1.62a1.13 1.13 0 0 1-1.15 1.95Z" />
    </svg>
  );
}

const fmt = (ms: number | null | undefined) => {
  if (ms == null) return "0:00";
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** Buttons never take focus from the editor, so music control doesn't interrupt typing. */
export function Ctl({ label, onClick, disabled, children, big }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode; big?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn(
        "flex items-center justify-center rounded-full text-foreground hover:bg-accent disabled:opacity-40 disabled:hover:bg-transparent",
        big ? "size-8 bg-foreground text-background hover:bg-foreground/85" : "size-7",
      )}
    >
      {children}
    </button>
  );
}

/** Interpolates progress between polls so the bar moves smoothly. */
export function useProgress(t: Track | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!t?.isPlaying) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [t?.isPlaying]);
  if (!t) return 0;
  const progress = t.isPlaying ? t.progressMs + Math.max(0, now - t.fetchedAt) : t.progressMs;
  return t.durationMs > 0 ? Math.min(t.durationMs, progress) : progress;
}

/** Seeking for whichever source drives the player; null when it can't seek. */
export function useSeek(state: PlayerState): ((ms: number) => void) | null {
  const local = useLocalSeek();
  if (state.mode === "local") {
    return state.local.data?.canSeek ? (ms) => local.mutate(ms) : null;
  }
  const p = state.playback.data;
  if (!state.premium || !p?.device || p.actions?.disallows?.seeking) return null;
  return (ms) => state.action.mutate(() => spotify.seek(ms));
}

/**
 * The song's timeline. When seeking is possible, click or drag anywhere on it (a bubble shows
 * the time under the pointer), or use the arrow keys (5 s; Home / End). While a seek is on
 * its way, the bar stays where it was dropped instead of jumping back to the old position.
 */
export function SeekBar({
  progress,
  duration,
  fetchedAt,
  onSeek,
  compact,
}: {
  progress: number;
  duration: number;
  /** When the player's position was last read; a pending seek ends once a newer reading agrees. */
  fetchedAt: number;
  onSeek: ((ms: number) => void) | null;
  compact?: boolean;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  // Where a seek went, and the progress / reading time when it was made.
  const [pending, setPending] = useState<{ ms: number; progress: number; fetchedAt: number } | null>(null);
  const canSeek = !!onSeek && duration > 0;

  // Until the player reports the new position (or 3 s of readings pass), show the seek target
  // moving along with playback instead of the old position.
  const expected = pending ? pending.ms + Math.max(0, progress - pending.progress) : progress;
  const waiting =
    !!pending && !(fetchedAt !== pending.fetchedAt && Math.abs(progress - expected) < 2500) && fetchedAt - pending.fetchedAt < 3000;
  const shown = drag ?? (waiting ? expected : progress);
  const pct = duration > 0 ? Math.min(100, (shown / duration) * 100) : 0;

  const msAt = (clientX: number) => {
    const r = bar.current!.getBoundingClientRect();
    return Math.round(Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * duration);
  };
  const seek = (ms: number) => {
    if (!onSeek) return;
    const clamped = Math.max(0, Math.min(duration - 1000, ms));
    setPending({ ms: clamped, progress, fetchedAt });
    onSeek(clamped);
  };
  const tip = drag ?? hover;

  return (
    <div className={cn("flex items-center gap-2 text-[10px] text-muted-foreground tabular-nums", compact ? "mt-1.5" : "mt-2")}>
      {!compact && <span className="w-8 text-right">{fmt(shown)}</span>}
      <div
        ref={bar}
        role={canSeek ? "slider" : "progressbar"}
        aria-label={canSeek ? "Seek" : "Playback progress"}
        aria-valuemin={0}
        aria-valuemax={Math.round(duration / 1000)}
        aria-valuenow={Math.round(shown / 1000)}
        aria-valuetext={`${fmt(shown)} of ${fmt(duration)}`}
        tabIndex={canSeek ? 0 : undefined}
        title={canSeek ? undefined : "Seeking isn't available for this player"}
        onPointerDown={(e) => {
          if (!canSeek || e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          setDrag(msAt(e.clientX));
        }}
        onPointerMove={(e) => {
          if (!canSeek) return;
          const ms = msAt(e.clientX);
          if (drag !== null) setDrag(ms);
          else setHover(ms);
        }}
        onPointerUp={(e) => {
          if (drag === null) return;
          seek(msAt(e.clientX));
          setDrag(null);
        }}
        onPointerCancel={() => setDrag(null)}
        onPointerLeave={() => setHover(null)}
        onKeyDown={(e) => {
          if (!canSeek) return;
          const step = e.shiftKey ? 15_000 : 5_000;
          const to =
            e.key === "ArrowRight" || e.key === "ArrowUp"
              ? shown + step
              : e.key === "ArrowLeft" || e.key === "ArrowDown"
                ? shown - step
                : e.key === "Home"
                  ? 0
                  : e.key === "End"
                    ? duration - 1000
                    : null;
          if (to === null) return;
          e.preventDefault();
          seek(to);
        }}
        className={cn(
          "group/seek relative flex flex-1 items-center outline-none",
          compact ? "h-3" : "h-4",
          canSeek && "cursor-pointer",
        )}
      >
        <div className={cn("relative w-full overflow-hidden rounded-full bg-muted transition-[height]", canSeek ? "h-1 group-hover/seek:h-1.5 group-focus-visible/seek:h-1.5" : "h-1")}>
          <div className={cn("h-full bg-[#1DB954]", drag === null && "transition-[width] duration-200 ease-linear")} style={{ width: `${pct}%` }} />
        </div>
        {canSeek && (
          <span
            aria-hidden
            className={cn(
              "absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground shadow ring-2 ring-background transition-opacity",
              drag !== null ? "opacity-100" : "opacity-0 group-hover/seek:opacity-100 group-focus-visible/seek:opacity-100",
            )}
            style={{ left: `${pct}%` }}
          />
        )}
        {canSeek && tip !== null && (
          <span
            aria-hidden
            className="pointer-events-none absolute bottom-full mb-1.5 -translate-x-1/2 rounded bg-foreground px-1.5 py-0.5 text-[10px] font-medium text-background shadow"
            style={{ left: `${(tip / duration) * 100}%` }}
          >
            {fmt(tip)}
          </span>
        )}
      </div>
      {!compact && <span className="w-8">{fmt(duration)}</span>}
    </div>
  );
}

/**
 * Two ways to drive Spotify:
 * - "api": Spotify's Web API (needs a connected account; control needs Premium).
 * - "local": the Spotify app on this computer through Windows' media controls. Used when the
 *   account isn't Premium (or isn't connected) and the Spotify app is open.
 */
export function usePlayerState() {
  const status = useSpotifyStatus();
  const connected = !!status.data?.connected;
  const me = useSpotifyMe(connected);
  const playback = usePlayback(connected);
  const action = useSpotifyAction();
  const free = useIsFree(me.data);
  const localSupported = !!useLocalSupported().data;
  const wantLocal = localSupported && (!connected || free);
  const local = useLocalSession(wantLocal);
  const localAction = useLocalAction();
  const mode: "api" | "local" = wantLocal && local.data ? "local" : "api";
  return { connected, playback, action, premium: !free, me, local, localAction, localSupported, mode, visible: connected || mode === "local" };
}

export type PlayerState = ReturnType<typeof usePlayerState>;

type Track = {
  title: string;
  artists: string;
  album: string;
  art: string | null;
  isPlaying: boolean;
  progressMs: number;
  durationMs: number;
  fetchedAt: number;
  url?: string;
};

/** The current track, from whichever source is driving the player. */
export function useTrack(state: PlayerState, artSize: number): Track | null {
  const l = state.mode === "local" ? state.local.data : null;
  const art = useLocalArtwork(l);
  if (l) {
    return {
      title: l.title,
      artists: l.artist,
      album: l.album,
      art: art.data ?? null,
      isPlaying: l.isPlaying,
      progressMs: l.positionMs,
      durationMs: l.durationMs,
      fetchedAt: state.local.dataUpdatedAt,
    };
  }
  const p = state.playback.data;
  if (!p?.item) return null;
  return {
    title: p.item.name,
    artists: p.item.artists.map((a) => a.name).join(", "),
    album: p.item.album.name,
    art: pickImage(p.item.album.images, artSize),
    isPlaying: p.is_playing,
    progressMs: p.progress_ms ?? 0,
    durationMs: p.item.duration_ms,
    fetchedAt: state.playback.dataUpdatedAt,
    url: p.item.external_urls.spotify,
  };
}

export function Transport({ state, size = "sm" }: { state: PlayerState; size?: "sm" | "lg" }) {
  const wrap = cn("flex items-center", size === "lg" ? "gap-3" : "gap-1");
  if (state.mode === "local" && state.local.data) {
    const l = state.local.data;
    const run = state.localAction;
    return (
      <div className={wrap}>
        <Ctl label="Previous" disabled={!l.canPrevious || run.isPending} onClick={() => run.mutate("previous")}>
          <SkipBack className="size-3.5" />
        </Ctl>
        <Ctl big label={l.isPlaying ? "Pause" : "Play"} disabled={!l.canPlayPause || run.isPending} onClick={() => run.mutate(l.isPlaying ? "pause" : "play")}>
          {run.isPending ? <Loader2 className="size-3.5 animate-spin" /> : l.isPlaying ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
        </Ctl>
        <Ctl label="Next" disabled={!l.canNext || run.isPending} onClick={() => run.mutate("next")}>
          <SkipForward className="size-3.5" />
        </Ctl>
      </div>
    );
  }
  const p = state.playback.data;
  const disallow = p?.actions?.disallows ?? {};
  const can = state.premium && !!p?.device;
  return (
    <div className={wrap}>
      <Ctl label="Previous" disabled={!can || disallow.skipping_prev} onClick={() => state.action.mutate(spotify.previous)}>
        <SkipBack className="size-3.5" />
      </Ctl>
      <Ctl
        big
        label={p?.is_playing ? "Pause" : "Play"}
        disabled={!state.premium}
        onClick={() => state.action.mutate(p?.is_playing ? spotify.pause : () => playAnywhere())}
      >
        {state.action.isPending ? <Loader2 className="size-3.5 animate-spin" /> : p?.is_playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
      </Ctl>
      <Ctl label="Next" disabled={!can || disallow.skipping_next} onClick={() => state.action.mutate(spotify.next)}>
        <SkipForward className="size-3.5" />
      </Ctl>
    </div>
  );
}

function NowPlaying({ state }: { state: PlayerState }) {
  const t = useTrack(state, 64);
  const progress = useProgress(t);
  const onSeek = useSeek(state);
  const err = state.playback.error;
  if (!t && state.mode === "api" && err instanceof SpotifyError && err.kind !== "rate-limited") {
    return <p className="text-xs text-muted-foreground">{err.message}</p>;
  }
  if (!t) {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <SpotifyLogo />
        <span className="flex-1">Nothing playing. Pick something in Music.</span>
      </div>
    );
  }
  return (
    <div>
      <div className="flex items-center gap-2.5">
        {t.art ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={t.art} alt={t.album ? `${t.album} cover` : ""} className={"size-9 shrink-0 rounded-md object-cover"} />
        ) : (
          <span className={"flex size-9 shrink-0 items-center justify-center rounded-md bg-muted"}>
            <SpotifyLogo />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium" title={t.title}>
            {t.title}
          </p>
          <p className="truncate text-xs text-muted-foreground">{t.artists}</p>
        </div>
        <Transport state={state} />
      </div>
      <SeekBar key={`${t.title}|${t.artists}`} progress={progress} duration={t.durationMs} fetchedAt={t.fetchedAt} onSeek={onSeek} compact />
    </div>
  );
}

/** Small player at the bottom of the page list, while something is playing. */
export function SpotifySidebarWidget() {
  const state = usePlayerState();
  const display = usePlayerDisplay();
  const panel = useUI((s) => s.panel);
  const setPanel = useUI((s) => s.setPanel);
  const playing = useTrack(state, 64);
  if (!state.visible || display.data !== "sidebar" || panel === "music" || !playing) return null;
  return (
    <section aria-label="Spotify" className="mx-2 mb-2 rounded-xl bg-background p-2.5">
      <NowPlaying state={state} />
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setPanel("music")}
        className="mt-0.5 flex w-full items-center gap-1.5 text-left text-xs text-muted-foreground hover:text-foreground"
      >
        <SpotifyLogo className="size-3" />
        <span className="flex-1 truncate">{state.mode === "local" ? "Spotify on this computer" : (state.playback.data?.device?.name ?? "Spotify")}</span>
        <Maximize2 className="size-3" aria-label="Open Music" />
      </button>
    </section>
  );
}

/** The Music button's picture: the cover of what's playing with its progress around it. */
export function MusicDisc() {
  const state = usePlayerState();
  const track = useTrack(state, 64);
  const progress = useProgress(track);
  if (!track?.art) return <Music className="size-5" strokeWidth={1.75} />;
  const done = track.durationMs > 0 ? Math.min(100, (progress / track.durationMs) * 100) : 0;
  return (
    <span className="flex size-8 items-center justify-center rounded-full" style={{ background: `conic-gradient(var(--brand) ${done}%, var(--border) 0)` }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={track.art} alt="" className="size-7 rounded-full object-cover" />
    </span>
  );
}

/** Optional mini player in the corner of the window (Settings → Integrations). */
export function SpotifyFloatingPlayer() {
  const state = usePlayerState();
  const display = usePlayerDisplay();
  const panel = useUI((s) => s.panel);
  const setPanel = useUI((s) => s.setPanel);
  if (!state.visible || display.data !== "floating" || panel) return null;
  return (
    <aside aria-label="Spotify mini player" className="fixed right-5 bottom-5 z-40 w-72 rounded-2xl border bg-popover p-3 shadow-lg">
      <NowPlaying state={state} />
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setPanel("music")}
        className="mt-1 ml-auto flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <Maximize2 className="size-3" /> Open Music
      </button>
    </aside>
  );
}

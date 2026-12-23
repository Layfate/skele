"use client";

import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, Heart, Link2, ListMusic, ListPlus, Loader2, Play, Search, Speaker, Volume2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { pickImage, playlistSize, spotify, SpotifyError, type PlayRequest, type SimplePlaylist, type SpotifyTrack, type TrackPage } from "../api";
import { embedUrl, parseSpotifyLink, removeLink, saveLink, type SpotifyLink } from "../links";
import { playAnywhere } from "../play";
import { spotifyKeys, useSavedLinks, useSpotifyConnect, useSpotifyStatus } from "../hooks";
import { SpotifyConnect } from "./spotify-connect";
import { SeekBar, SpotifyLogo, Transport, useProgress, usePlayerState, useSeek, useTrack, type PlayerState } from "./spotify-player";

type Embed = SpotifyLink & { title: string };

export function MusicPanel() {
  const state = usePlayerState();
  const [embed, setEmbed] = useState<Embed | null>(null);

  /** Plays a pick on Spotify; accounts that can't be controlled get Spotify's own player here. */
  const pick = (request: PlayRequest, link: Embed) => {
    if (!state.premium) return setEmbed(link);
    state.action.mutate(() => playAnywhere(request), {
      onSuccess: () => setEmbed(null),
      onError: (e) => e instanceof SpotifyError && e.kind === "premium" && setEmbed(link),
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {embed ? <EmbeddedPlayer embed={embed} onClose={() => setEmbed(null)} /> : state.visible && <NowPlaying state={state} />}
      {state.connected ? <Library state={state} onPick={pick} /> : <NotConnected onPlay={setEmbed} />}
    </div>
  );
}

function EmbeddedPlayer({ embed, onClose }: { embed: Embed; onClose: () => void }) {
  const small = embed.type === "track" || embed.type === "episode";
  return (
    <div className="shrink-0 px-3 pb-3">
      <iframe
        key={embed.id}
        src={embedUrl(embed)}
        title={`Spotify player: ${embed.title}`}
        height={small ? 152 : 352}
        allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
        className="w-full rounded-xl border-0"
      />
      <div className="mt-1.5 flex items-start gap-2 text-xs text-muted-foreground">
        <p className="flex-1">Spotify may only play short previews here.</p>
        <button type="button" onClick={onClose} className="shrink-0 underline underline-offset-2 hover:text-foreground">
          Close player
        </button>
      </div>
    </div>
  );
}

function NowPlaying({ state }: { state: PlayerState }) {
  const track = useTrack(state, 300);
  const progress = useProgress(track);
  const seek = useSeek(state);
  if (!track) {
    const problem = state.playback.error;
    return problem instanceof SpotifyError && problem.kind !== "rate-limited" ? <Note>{problem.message}</Note> : null;
  }
  return (
    <section aria-label="Now playing" className="shrink-0 px-4 pb-4">
      <div className="flex items-center gap-3.5">
        {track.art ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={track.art} alt={track.album ? `${track.album} cover` : ""} className="size-20 shrink-0 rounded-xl object-cover" />
        ) : (
          <span className="flex size-20 shrink-0 items-center justify-center rounded-xl bg-muted">
            <SpotifyLogo className="size-6" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold" title={track.title}>
            {track.title}
          </p>
          <p className="truncate text-muted-foreground">{track.artists}</p>
          <div className="mt-1.5 -ml-1.5 flex items-center justify-between">
            <Transport state={state} />
            {state.mode === "api" && <DeviceMenu state={state} />}
          </div>
        </div>
      </div>
      <SeekBar key={`${track.title}|${track.artists}`} progress={progress} duration={track.durationMs} fetchedAt={track.fetchedAt} onSeek={seek} />
    </section>
  );
}

function DeviceMenu({ state }: { state: PlayerState }) {
  const [open, setOpen] = useState(false);
  const devices = useQuery({ queryKey: spotifyKeys.devices, queryFn: spotify.devices, enabled: open, retry: false, staleTime: 0 });
  const current = state.playback.data?.device;
  const [volume, setVolume] = useState<number | null>(null);
  const hasVolume = !!current && current.volume_percent !== null && current.supports_volume !== false;
  const applyVolume = () => {
    if (volume !== null) state.action.mutate(() => spotify.volume(volume), { onSettled: () => setVolume(null) });
  };
  if (!state.premium) return null;
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Volume and devices"
          title={current ? `Playing on ${current.name}` : "Devices"}
          className="flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground aria-expanded:bg-accent"
        >
          <Speaker className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {hasVolume && (
          <label className="flex items-center gap-2.5 px-2 py-2 text-muted-foreground">
            <Volume2 className="size-4 shrink-0" />
            <input
              type="range"
              min={0}
              max={100}
              aria-label="Volume"
              value={volume ?? current.volume_percent ?? 50}
              onChange={(e) => setVolume(Number(e.target.value))}
              onPointerUp={applyVolume}
              onKeyDown={(e) => e.stopPropagation()}
              onKeyUp={applyVolume}
              className="min-w-0 flex-1 accent-[var(--brand)]"
            />
          </label>
        )}
        {devices.isPending && <Skeleton className="m-2 h-6" />}
        {devices.data?.map((d) => (
          <DropdownMenuItem key={d.id ?? d.name} disabled={!d.id || d.is_restricted} onSelect={() => !d.is_active && state.action.mutate(() => spotify.transfer(d.id!))}>
            <Speaker className={cn(d.is_active && "text-brand")} />
            <span className="min-w-0 flex-1 truncate">{d.name}</span>
            {d.is_active && <span className="text-xs text-muted-foreground">Playing</span>}
          </DropdownMenuItem>
        ))}
        {(devices.error || devices.data?.length === 0) && <Note>{devices.error ? devices.error.message : "Open Spotify on a device to see it here."}</Note>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ── Choosing music ─────────────────────────────────────────────────────────────────────────

type Pick = (request: PlayRequest, link: Embed) => void;
type View = { kind: "playlist"; playlist: SimplePlaylist } | { kind: "liked" } | null;

function Library({ state, onPick }: { state: PlayerState; onPick: Pick }) {
  const [query, setQuery] = useState("");
  const [term, setTerm] = useState("");
  const [view, setView] = useState<View>(null);
  // Searches shortly after typing stops.
  useEffect(() => {
    const t = setTimeout(() => setTerm(query.trim()), 350);
    return () => clearTimeout(t);
  }, [query]);

  return (
    <>
      <div className="relative mx-3 mb-2 shrink-0">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search songs and playlists"
          aria-label="Search Spotify"
          className="h-10 rounded-xl border-transparent bg-muted pl-9"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 scrollbar-thin">
        {query.trim() ? (
          <Results term={term} state={state} onPick={onPick} onOpen={(playlist) => (setQuery(""), setView({ kind: "playlist", playlist }))} />
        ) : view ? (
          <TrackList view={view} state={state} onPick={onPick} onBack={() => setView(null)} />
        ) : (
          <Shelf state={state} onPick={onPick} onOpen={setView} />
        )}
      </div>
    </>
  );
}

const artists = (t: SpotifyTrack) => t.artists.map((a) => a.name).join(", ");
const songLink = (t: SpotifyTrack): Embed => ({ type: "track", id: t.id, title: t.name });

function Row({
  image,
  icon,
  title,
  subtitle,
  current,
  onClick,
  children,
}: {
  image?: string | null;
  icon?: ReactNode;
  title: string;
  subtitle?: string;
  current?: boolean;
  onClick: () => void;
  children?: ReactNode;
}) {
  return (
    <li className="group/row flex items-center rounded-xl hover:bg-accent">
      <button type="button" onClick={onClick} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-1.5 text-left">
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={image} alt="" className="size-11 shrink-0 rounded-lg object-cover" />
        ) : (
          <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">{icon ?? <ListMusic className="size-5" />}</span>
        )}
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate", current && "font-semibold text-brand")}>{title}</span>
          {subtitle && <span className="block truncate text-xs text-muted-foreground">{subtitle}</span>}
        </span>
      </button>
      {children}
    </li>
  );
}

function Song({ track, state, onClick }: { track: SpotifyTrack; state: PlayerState; onClick: () => void }) {
  const current = state.playback.data?.item?.uri === track.uri;
  return (
    <Row image={pickImage(track.album.images)} title={track.name} subtitle={artists(track)} current={current} onClick={onClick}>
      {state.premium && (
        <button
          type="button"
          aria-label={`Add ${track.name} to the queue`}
          title="Add to queue"
          onClick={() => state.action.mutate(() => spotify.queue(track.uri), { onSuccess: () => toast.success(`“${track.name}” added to the queue`) })}
          className="mr-1.5 flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground opacity-0 group-hover/row:opacity-100 hover:bg-background hover:text-foreground focus-visible:opacity-100"
        >
          <ListPlus className="size-4" />
        </button>
      )}
    </Row>
  );
}

function PlaylistRow({ playlist, onOpen }: { playlist: SimplePlaylist; onOpen: (p: SimplePlaylist) => void }) {
  const size = playlistSize(playlist);
  return (
    <Row
      image={pickImage(playlist.images)}
      title={playlist.name}
      subtitle={size === undefined ? (playlist.owner.display_name ?? undefined) : `${size} song${size === 1 ? "" : "s"}`}
      onClick={() => onOpen(playlist)}
    />
  );
}

const heading = "px-2 pt-3 pb-1 font-medium text-muted-foreground";

function Shelf({ state, onPick, onOpen }: { state: PlayerState; onPick: Pick; onOpen: (v: View) => void }) {
  const playlists = useQuery({ queryKey: spotifyKeys.playlists, queryFn: spotify.playlists, retry: false });
  const recent = useQuery({ queryKey: spotifyKeys.recent, queryFn: spotify.recentlyPlayed, retry: false });
  // The same song played twice is listed once.
  const songs = [...new Map((recent.data ?? []).map((r) => [r.track.uri, r.track])).values()].slice(0, 5);
  return (
    <>
      <ul>
        <Row icon={<Heart className="size-5 text-brand" />} title="Liked songs" onClick={() => onOpen({ kind: "liked" })} />
      </ul>
      {songs.length > 0 && (
        <>
          <h3 className={heading}>Played recently</h3>
          <ul>
            {songs.map((t) => (
              <Song key={t.uri} track={t} state={state} onClick={() => onPick({ uris: [t.uri] }, songLink(t))} />
            ))}
          </ul>
        </>
      )}
      <h3 className={heading}>Playlists</h3>
      {playlists.error ? (
        <Note>{playlists.error.message}</Note>
      ) : !playlists.data ? (
        <Loading />
      ) : playlists.data.length ? (
        <ul>
          {playlists.data.filter(Boolean).map((p) => (
            <PlaylistRow key={p.id} playlist={p} onOpen={(playlist) => onOpen({ kind: "playlist", playlist })} />
          ))}
        </ul>
      ) : (
        <Note>Playlists you make or follow on Spotify show up here.</Note>
      )}
    </>
  );
}

function Results({ term, state, onPick, onOpen }: { term: string; state: PlayerState; onPick: Pick; onOpen: (p: SimplePlaylist) => void }) {
  const results = useQuery({ queryKey: ["spotify", "search", term], queryFn: () => spotify.search(term), enabled: !!term, retry: false, staleTime: 5 * 60_000 });
  if (results.error) return <Note>{results.error.message}</Note>;
  if (!results.data) return <Loading />;
  const songs = results.data.tracks.items;
  const playlists = results.data.playlists.items.filter((p): p is SimplePlaylist => !!p);
  if (!songs.length && !playlists.length) return <Note>Nothing on Spotify matches “{term}”.</Note>;
  return (
    <>
      <ul>
        {songs.map((t) => (
          <Song key={t.uri} track={t} state={state} onClick={() => onPick({ uris: [t.uri] }, songLink(t))} />
        ))}
      </ul>
      {playlists.length > 0 && <h3 className={heading}>Playlists</h3>}
      <ul>
        {playlists.map((p) => (
          <PlaylistRow key={p.id} playlist={p} onOpen={onOpen} />
        ))}
      </ul>
    </>
  );
}

function TrackList({ view, state, onPick, onBack }: { view: NonNullable<View>; state: PlayerState; onPick: Pick; onBack: () => void }) {
  const playlist = view.kind === "playlist" ? view.playlist : null;
  const canReadLiked = useSpotifyStatus().data?.canReadLiked;
  const reconnect = useSpotifyConnect();
  const blocked = !playlist && canReadLiked === false;
  const list = useInfiniteQuery({
    queryKey: playlist ? ["spotify", "playlist", playlist.id] : spotifyKeys.liked,
    queryFn: ({ pageParam }): Promise<TrackPage> => (playlist ? spotify.playlistTracks(playlist.id, pageParam) : spotify.liked(pageParam)),
    initialPageParam: 0,
    getNextPageParam: (last) => last.next,
    enabled: !blocked,
    retry: false,
    staleTime: 5 * 60_000,
  });
  const tracks = list.data?.pages.flatMap((p) => p.tracks) ?? [];
  const whole: Embed | null = playlist && { type: "playlist", id: playlist.id, title: playlist.name };

  const play = (t?: SpotifyTrack) => {
    // Inside a playlist the rest of it keeps playing. Liked songs have no address of their own,
    // so the song and the ones after it are sent as a list.
    if (playlist && whole) return onPick({ context_uri: playlist.uri, ...(t ? { offset: { uri: t.uri } } : {}) }, t ? songLink(t) : whole);
    const from = t ? tracks.indexOf(t) : 0;
    const first = tracks[from];
    if (first) onPick({ uris: tracks.slice(from, from + 100).map((x) => x.uri) }, songLink(first));
  };

  return (
    <>
      <div className="sticky top-0 z-10 flex items-center gap-1 bg-background pb-1">
        <Button variant="ghost" size="icon" aria-label="Back to your library" onClick={onBack}>
          <ArrowLeft />
        </Button>
        <h3 className="min-w-0 flex-1 truncate text-base font-semibold">{playlist?.name ?? "Liked songs"}</h3>
        {(playlist || tracks.length > 0) && !blocked && (
          <Button onClick={() => play()} className="rounded-full">
            <Play className="fill-current" /> Play
          </Button>
        )}
      </div>
      {blocked ? (
        <div className="space-y-3 p-2">
          <p>Connect Spotify again to allow Skele to list your liked songs.</p>
          {reconnect.error && <p role="alert">{reconnect.error}</p>}
          <Button disabled={reconnect.connecting} onClick={() => void reconnect.start()}>
            {reconnect.connecting && <Loader2 className="animate-spin" />} Connect again
          </Button>
        </div>
      ) : list.error ? (
        // Spotify keeps the contents of some playlists to itself; they can still be played.
        <Note>{playlist && list.error instanceof SpotifyError && list.error.kind === "forbidden" ? "Spotify doesn't share this playlist's songs, but you can play it." : list.error.message}</Note>
      ) : !list.data ? (
        <Loading />
      ) : tracks.length ? (
        <ul>
          {tracks.map((t, i) => (
            <Song key={`${t.uri}-${i}`} track={t} state={state} onClick={() => play(t)} />
          ))}
        </ul>
      ) : (
        <Note>No songs here yet.</Note>
      )}
      {list.hasNextPage && (
        <Button variant="ghost" className="mt-1 w-full" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
          {list.isFetchingNextPage && <Loader2 className="animate-spin" />} Show more
        </Button>
      )}
    </>
  );
}

// ── Without an account ─────────────────────────────────────────────────────────────────────

function NotConnected({ onPlay }: { onPlay: (e: Embed) => void }) {
  const qc = useQueryClient();
  const links = useSavedLinks().data ?? [];
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const add = async (raw: string) => {
    const link = parseSpotifyLink(raw);
    if (!link) return setError("That isn't a Spotify link. In Spotify, choose Share, then Copy link.");
    setError(null);
    try {
      onPlay(await saveLink(link));
      setText("");
      qc.invalidateQueries({ queryKey: spotifyKeys.links });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 scrollbar-thin">
      <h2 className="text-lg font-semibold">Play something now</h2>
      <p className="mt-1 text-muted-foreground">Paste a link to any song, album or playlist. No sign-in needed.</p>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void add(text);
        }}
      >
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData("text");
            if (!parseSpotifyLink(pasted)) return;
            e.preventDefault();
            void add(pasted);
          }}
          placeholder="https://open.spotify.com/…"
          aria-label="Spotify link"
          spellCheck={false}
        />
        <Button type="submit" variant="outline" disabled={!text.trim()}>
          Play
        </Button>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-destructive">
          {error}
        </p>
      )}
      {links.length > 0 && (
        <ul aria-label="Saved links" className="mt-2 -mx-2">
          {links.map((l) => (
            <Row key={l.id} image={l.image} icon={<Link2 className="size-5" />} title={l.title} onClick={() => onPlay(l)}>
              <button
                type="button"
                aria-label={`Remove ${l.title}`}
                onClick={async () => {
                  await removeLink(l.id);
                  qc.invalidateQueries({ queryKey: spotifyKeys.links });
                }}
                className="mr-1.5 flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground opacity-0 group-hover/row:opacity-100 hover:bg-background hover:text-foreground focus-visible:opacity-100"
              >
                <X className="size-4" />
              </button>
            </Row>
          ))}
        </ul>
      )}

      <h2 className="mt-8 text-lg font-semibold">Connect your Spotify</h2>
      <p className="mt-1 mb-4 text-muted-foreground">Full songs, search, your playlists and liked songs, and control of what&apos;s playing.</p>
      <SpotifyConnect />
    </div>
  );
}

function Loading() {
  return (
    <div className="space-y-2 p-2" aria-label="Loading">
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-11 rounded-lg" />
      ))}
    </div>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="px-3 py-2 text-muted-foreground">{children}</p>;
}

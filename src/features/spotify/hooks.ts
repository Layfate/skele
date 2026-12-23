"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { appMeta } from "@/data/registry";
import { spotify, SpotifyError, type SpotifyMe } from "./api";
import {
  beginConnect,
  cancelConnect,
  disconnect,
  errorText,
  getClientId,
  hasScope,
  isConnected,
  KEY_FREE,
  setClientId,
  SpotifyAuthError,
  type DesktopSignIn,
} from "./auth";
import { savedLinks } from "./links";
import { localArtwork, localControl, localControlSupported, localSeek, localSession, type LocalAction, type LocalSession } from "./local";

export type PlayerDisplay = "sidebar" | "floating" | "off";
export const spotifyKeys = {
  status: ["spotify", "status"] as const,
  me: ["spotify", "me"] as const,
  playback: ["spotify", "playback"] as const,
  devices: ["spotify", "devices"] as const,
  playlists: ["spotify", "playlists"] as const,
  recent: ["spotify", "recent"] as const,
  liked: ["spotify", "liked"] as const,
  links: ["spotify-links"] as const,
  free: ["spotify", "free"] as const,
  display: ["spotify", "display"] as const,
  localSupported: ["spotify", "local", "supported"] as const,
  local: ["spotify", "local", "session"] as const,
};

export function useSpotifyStatus() {
  return useQuery({
    queryKey: spotifyKeys.status,
    queryFn: async () => ({ connected: await isConnected(), clientId: await getClientId(), canReadLiked: await hasScope("user-library-read") }),
    staleTime: Infinity,
  });
}

export function usePlayerDisplay() {
  return useQuery({ queryKey: spotifyKeys.display, queryFn: async () => (await appMeta.get<PlayerDisplay>("spotify:display")) ?? "sidebar", staleTime: Infinity });
}

export function useSetPlayerDisplay() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (d: PlayerDisplay) => appMeta.set("spotify:display", d),
    onMutate: (d) => qc.setQueryData(spotifyKeys.display, d),
  });
}

function useVisible() {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const on = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return visible;
}

export function useSpotifyMe(enabled: boolean) {
  return useQuery({ queryKey: spotifyKeys.me, queryFn: spotify.me, enabled, staleTime: 10 * 60_000, retry: false });
}

/**
 * Whether this account can't control playback. Spotify used to say so in the profile
 * (`product`); newer apps only find out when a command is refused, so that is remembered.
 */
export function useIsFree(me: SpotifyMe | null | undefined) {
  const refused = useQuery({ queryKey: spotifyKeys.free, queryFn: async () => !!(await appMeta.get<boolean>(KEY_FREE)), staleTime: Infinity });
  return me?.product ? me.product !== "premium" : !!refused.data;
}

/** Links saved to play without an account. */
export const useSavedLinks = () => useQuery({ queryKey: spotifyKeys.links, queryFn: savedLinks, staleTime: Infinity });

/** Signing in to Spotify, with what to show while the browser is open. */
export function useSpotifyConnect() {
  const qc = useQueryClient();
  const [connecting, setConnecting] = useState(false);
  const [signIn, setSignIn] = useState<DesktopSignIn | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Pass a Client ID to save it first. */
  const start = async (clientId?: string) => {
    setConnecting(true);
    setError(null);
    try {
      if (clientId) {
        await setClientId(clientId);
        await qc.invalidateQueries({ queryKey: spotifyKeys.status });
      }
      // In a browser this leaves the page; it comes back signed in.
      if ((await beginConnect({ onWaiting: setSignIn })) === "redirected") return;
      await qc.invalidateQueries({ queryKey: ["spotify"] });
      toast.success("Spotify connected");
    } catch (e) {
      if (!(e instanceof SpotifyAuthError && e.code === "cancelled")) setError(errorText(e, "Couldn't start the Spotify sign-in. Try again."));
    }
    setConnecting(false);
    setSignIn(null);
  };
  return { connecting, signIn, error, start, cancel: () => void cancelConnect() };
}

export function useSpotifyDisconnect() {
  const qc = useQueryClient();
  return async () => {
    await disconnect();
    qc.removeQueries({ queryKey: ["spotify"] });
    qc.invalidateQueries({ queryKey: spotifyKeys.status });
    toast.success("Spotify disconnected");
  };
}

/** Current playback, polled while the window is visible (Spotify has no push API for the web). */
export function usePlayback(enabled: boolean) {
  const visible = useVisible();
  return useQuery({
    queryKey: spotifyKeys.playback,
    queryFn: spotify.playback,
    enabled,
    refetchInterval: (q) => {
      const err = q.state.error;
      if (err instanceof SpotifyError && err.kind === "rate-limited") return (err.retryAfter ?? 10) * 1000;
      return visible ? 4000 : false;
    },
    retry: false,
  });
}

/** Runs a playback command, explains failures, and refreshes state shortly after. */
export function useSpotifyAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (fn: () => Promise<unknown>) => fn(),
    onSuccess: () => {
      // Spotify applies commands asynchronously; give it a moment before re-reading.
      setTimeout(() => qc.invalidateQueries({ queryKey: spotifyKeys.playback }), 350);
      setTimeout(() => qc.invalidateQueries({ queryKey: spotifyKeys.playback }), 1200);
    },
    onError: (e) => {
      if (e instanceof SpotifyError && e.kind === "not-connected") qc.invalidateQueries({ queryKey: spotifyKeys.status });
      if (e instanceof SpotifyError && e.kind === "premium") {
        qc.setQueryData(spotifyKeys.free, true);
        void appMeta.set(KEY_FREE, true);
      }
      toast.error(e instanceof Error ? e.message : "Spotify request failed");
    },
  });
}

/** Whether this copy of Skele can control the Spotify app directly (Windows desktop app). */
export function useLocalSupported() {
  return useQuery({ queryKey: spotifyKeys.localSupported, queryFn: localControlSupported, staleTime: Infinity });
}

/** What the Spotify app on this computer is playing, polled while the window is visible. */
export function useLocalSession(enabled: boolean) {
  const visible = useVisible();
  return useQuery({
    queryKey: spotifyKeys.local,
    queryFn: localSession,
    enabled,
    refetchInterval: visible ? 2000 : false,
    retry: false,
  });
}

/** Cover art for the local track; refetched only when the track changes. */
export function useLocalArtwork(session: LocalSession | null | undefined) {
  return useQuery({
    queryKey: ["spotify", "local", "art", session?.title, session?.artist, session?.album],
    queryFn: localArtwork,
    enabled: !!session,
    staleTime: Infinity,
    gcTime: 60_000,
    retry: 1,
  });
}

/** Seeks in the Spotify app on this computer. */
export function useLocalSeek() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (positionMs: number) => localSeek(positionMs),
    onSuccess: () => {
      setTimeout(() => qc.invalidateQueries({ queryKey: spotifyKeys.local }), 300);
      setTimeout(() => qc.invalidateQueries({ queryKey: spotifyKeys.local }), 1200);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't move in the song"),
  });
}

export function useLocalAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (action: LocalAction) => localControl(action),
    onSuccess: () => {
      setTimeout(() => qc.invalidateQueries({ queryKey: spotifyKeys.local }), 250);
      setTimeout(() => qc.invalidateQueries({ queryKey: spotifyKeys.local }), 1000);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't control Spotify"),
  });
}

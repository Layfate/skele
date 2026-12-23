// Spotify links work without connecting an account: Spotify's own embedded player plays them.

import { appMeta } from "@/data/registry";

const TYPES = ["track", "album", "playlist", "artist", "show", "episode"] as const;
export type SpotifyLink = { type: (typeof TYPES)[number]; id: string };
export type SavedLink = SpotifyLink & { title: string; image: string | null };

const KEY = "spotify:links";
const MAX = 50;

/** Reads a share link (`https://open.spotify.com/playlist/…`) or a URI (`spotify:track:…`). */
export function parseSpotifyLink(raw: string): SpotifyLink | null {
  const text = raw.trim();
  const uri = /^spotify:([a-z]+):([0-9A-Za-z]{10,40})$/.exec(text);
  let type = uri?.[1];
  let id = uri?.[2];
  if (!uri) {
    try {
      const url = new URL(text);
      if (url.hostname !== "open.spotify.com") return null;
      // Links can start with a language ("/intl-de/track/…") or be an embed link.
      const parts = url.pathname.split("/").filter((p) => p && p !== "embed" && !p.startsWith("intl-"));
      [type, id] = parts;
    } catch {
      return null;
    }
  }
  if (!id || !/^[0-9A-Za-z]{10,40}$/.test(id) || !TYPES.includes(type as SpotifyLink["type"])) return null;
  return { type: type as SpotifyLink["type"], id };
}

export const openUrl = (l: SpotifyLink) => `https://open.spotify.com/${l.type}/${l.id}`;
export const embedUrl = (l: SpotifyLink) => `https://open.spotify.com/embed/${l.type}/${l.id}?utm_source=generator`;

export const savedLinks = async () => (await appMeta.get<SavedLink[]>(KEY)) ?? [];

export async function saveLink(link: SpotifyLink): Promise<SavedLink> {
  const saved: SavedLink = { ...link, title: `Spotify ${link.type}`, image: null };
  try {
    const res = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(openUrl(link))}`);
    if (res.status === 404) throw new Error("Spotify couldn't find that link. Is the playlist private?");
    const data = (await res.json()) as { title?: string; thumbnail_url?: string };
    saved.title = data.title || saved.title;
    saved.image = data.thumbnail_url ?? null;
  } catch (e) {
    // The name and cover are only decoration: offline, the link is kept without them.
    if (e instanceof Error && e.message.startsWith("Spotify couldn't")) throw e;
  }
  const rest = (await savedLinks()).filter((l) => l.id !== link.id);
  await appMeta.set(KEY, [saved, ...rest].slice(0, MAX));
  return saved;
}

export async function removeLink(id: string) {
  await appMeta.set(
    KEY,
    (await savedLinks()).filter((l) => l.id !== id),
  );
}

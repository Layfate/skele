import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appMeta } from "@/data/registry";
import { playlistSize, spotify, type SpotifyDevice } from "@/features/spotify/api";
import { embedUrl, parseSpotifyLink, saveLink, savedLinks } from "@/features/spotify/links";
import { chooseDevice, playAnywhere } from "@/features/spotify/play";

const desktop = vi.hoisted(() => ({ on: false, open: vi.fn(async () => true) }));
vi.mock("@/lib/desktop", async (original) => ({ ...(await original<object>()), isDesktop: () => desktop.on, openExternal: desktop.open }));

const device = (id: string, more: Partial<SpotifyDevice> = {}) => ({ id, name: id, type: "Smartphone", is_active: false, is_restricted: false, volume_percent: 50, ...more }) as SpotifyDevice;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const track = (n: string) => ({ id: n, uri: `spotify:track:${n}`, name: n, artists: [], album: { name: n, images: [] } });

beforeEach(async () => {
  desktop.on = false;
  desktop.open.mockClear();
  await appMeta.set("spotify:tokens", { accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 3_600_000, scope: "" });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await appMeta.delete("spotify:tokens");
  await appMeta.delete("spotify:links");
});

describe("choosing where to play", () => {
  it("prefers the active device, then a computer", () => {
    expect(chooseDevice([device("phone"), device("pc", { type: "Computer" })])?.id).toBe("pc");
    expect(chooseDevice([device("phone", { is_active: true }), device("pc", { type: "Computer" })])?.id).toBe("phone");
    expect(chooseDevice([device("tv", { is_restricted: true })])).toBeNull();
  });

  /** No device is active; `devices` lists what each later look finds. */
  const noActive = (devices: SpotifyDevice[][]) => {
    const played: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.includes("/player/devices")) return json({ devices: devices.length > 1 ? devices.shift() : devices[0] });
      if (!url.includes("device_id")) return json({ error: { status: 404, reason: "NO_ACTIVE_DEVICE", message: "No active device" } }, 404);
      played.push(new URL(url).searchParams.get("device_id")!);
      return new Response(null, { status: 204 });
    });
    return played;
  };

  it("wakes a device that isn't active", async () => {
    const played = noActive([[device("phone")]]);
    await playAnywhere({ uris: ["spotify:track:a"] });
    expect(played).toEqual(["phone"]);
    expect(desktop.open).not.toHaveBeenCalled();
  });

  it("opens Spotify in the desktop app and waits for it", async () => {
    desktop.on = true;
    const played = noActive([[], [], [device("pc", { type: "Computer" })]]);
    await playAnywhere(undefined, async () => {});
    expect(desktop.open).toHaveBeenCalledWith("spotify:");
    expect(played).toEqual(["pc"]);
  });

  it("says what to do when there's nothing to play on", async () => {
    noActive([[]]);
    await expect(playAnywhere()).rejects.toThrow(/Open Spotify on your computer or phone/);
  });
});

describe("Spotify's 2026 response shapes", () => {
  const base = { id: "p", name: "p", uri: "u", images: null, owner: { display_name: null } };
  it("counts songs under either name", () => {
    expect(playlistSize({ ...base, items: { total: 3 } })).toBe(3);
    expect(playlistSize({ ...base, tracks: { total: 4 } })).toBe(4);
    expect(playlistSize(base)).toBeUndefined();
  });

  it("reads playlist entries under either name, without removed songs", async () => {
    vi.stubGlobal("fetch", async () => json({ items: [{ item: track("a") }, { track: track("b") }, { item: null }], total: 60 }));
    const page = await spotify.playlistTracks("p");
    expect(page.tracks.map((t) => t.name)).toEqual(["a", "b"]);
    expect(page.next).toBe(50);
    expect((await spotify.playlistTracks("p", 50)).next).toBeNull();
  });
});

describe("Spotify links", () => {
  const id = "37i9dQZF1DWZeKCadgRdKQ";
  it("reads share links and URIs, and nothing else", () => {
    expect(parseSpotifyLink(` https://open.spotify.com/playlist/${id}?si=abc `)).toEqual({ type: "playlist", id });
    expect(parseSpotifyLink(`https://open.spotify.com/intl-de/track/${id}`)).toEqual({ type: "track", id });
    expect(parseSpotifyLink(`spotify:album:${id}`)).toEqual({ type: "album", id });
    for (const bad of ["", "hello", `https://evil.com/playlist/${id}`, `https://open.spotify.com.evil.com/track/${id}`, `https://open.spotify.com/user/${id}`, "https://open.spotify.com/track/../../x"])
      expect(parseSpotifyLink(bad)).toBeNull();
    expect(embedUrl({ type: "track", id })).toMatch(/^https:\/\/open\.spotify\.com\/embed\/track\//);
  });

  it("keeps a link once, even offline", async () => {
    vi.stubGlobal("fetch", async () => json({ title: "Deep Focus", thumbnail_url: "https://i.scdn.co/x" }));
    await saveLink({ type: "playlist", id });
    expect((await savedLinks())[0].title).toBe("Deep Focus");
    vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("offline")));
    await saveLink({ type: "playlist", id });
    expect(await savedLinks()).toEqual([{ type: "playlist", id, title: "Spotify playlist", image: null }]);
  });
});

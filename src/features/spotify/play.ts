// Starting music without making the user think about devices.

import { isDesktop, openExternal } from "@/lib/desktop";
import { spotify, SpotifyError, type PlayRequest, type SpotifyDevice } from "./api";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The device to start on: the active one, else a computer, else anything that can be controlled. */
export function chooseDevice(devices: SpotifyDevice[]): SpotifyDevice | null {
  const usable = devices.filter((d) => d.id && !d.is_restricted);
  return usable.find((d) => d.is_active) ?? usable.find((d) => d.type === "Computer") ?? usable[0] ?? null;
}

/**
 * Plays on the active device. With none active it wakes another one, and in the desktop app it
 * opens Spotify on this computer and waits for it to appear.
 */
export async function playAnywhere(body?: PlayRequest, pause = wait): Promise<void> {
  try {
    await spotify.play(body);
    return;
  } catch (e) {
    if (!(e instanceof SpotifyError) || e.kind !== "no-device") throw e;
  }
  let device = chooseDevice(await spotify.devices());
  if (!device && isDesktop() && (await openExternal("spotify:").catch(() => false))) {
    for (let i = 0; i < 12 && !device; i++) {
      await pause(1000);
      device = chooseDevice(await spotify.devices());
    }
  }
  if (!device) throw new SpotifyError("no-device", "Open Spotify on your computer or phone, then pick the song again.");
  await spotify.play(body, device.id!);
}

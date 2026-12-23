"use client";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { SettingsCard } from "@/features/settings/components/settings-page";
import { errorText } from "../auth";
import {
  useIsFree,
  useLocalSupported,
  usePlayerDisplay,
  useSetPlayerDisplay,
  useSpotifyDisconnect,
  useSpotifyMe,
  useSpotifyStatus,
  type PlayerDisplay,
} from "../hooks";
import { SpotifyConnect } from "./spotify-connect";
import { SpotifyLogo } from "./spotify-player";

export function SpotifySettings() {
  const status = useSpotifyStatus();
  const me = useSpotifyMe(!!status.data?.connected);
  const free = useIsFree(me.data);
  const display = usePlayerDisplay();
  const setDisplay = useSetPlayerDisplay();
  const disconnect = useSpotifyDisconnect();
  const localSupported = !!useLocalSupported().data;
  if (!status.data) return <Skeleton className="h-48" />;

  return (
    <SettingsCard title="Spotify" description="Pick and control music from Skele. Nothing is sent to Spotify until you connect.">
      {status.data.connected ? (
        <div className="flex items-center gap-3">
          <SpotifyLogo className="size-8" />
          <div className="min-w-0 flex-1">
            <p className="font-medium">Connected{me.data?.display_name ? ` as ${me.data.display_name}` : ""}</p>
            <p className="text-muted-foreground">
              {me.error
                ? errorText(me.error, "Spotify didn't return your account details.")
                : free
                  ? "Free account. Songs you pick play in Spotify's own player inside Skele."
                  : "Open Music in the side panel to pick something."}
            </p>
          </div>
          <Button variant="outline" onClick={() => void disconnect()}>
            Disconnect
          </Button>
        </div>
      ) : (
        <SpotifyConnect />
      )}

      {(status.data.connected || localSupported) && (
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <span className="mr-1 text-muted-foreground">Small player</span>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Where to show the small player">
            {(
              [
                ["sidebar", "Under your pages"],
                ["floating", "In the corner"],
                ["off", "Hidden"],
              ] as [PlayerDisplay, string][]
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={display.data === value}
                onClick={() => setDisplay.mutate(value)}
                className={cn("h-8 rounded-full px-3 hover:bg-accent", display.data === value ? "bg-brand-soft font-medium" : "text-muted-foreground")}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
    </SettingsCard>
  );
}

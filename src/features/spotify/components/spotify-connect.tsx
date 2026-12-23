"use client";

import { useState } from "react";
import { Copy, ExternalLink, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isClientId, originProblem, redirectUri } from "../auth";
import { useSpotifyConnect, useSpotifyStatus } from "../hooks";

const NEW_APP = "https://developer.spotify.com/dashboard/create";

const copy = async (text: string, done: string) => {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(done);
  } catch {
    toast.error("Couldn't copy. Select the text and copy it yourself.");
  }
};

/**
 * Connects Spotify. With a Client ID already known it's one button. Without one, Spotify makes
 * each person create a (free) app first; this keeps that to two steps, and pasting the ID
 * starts the sign-in by itself.
 */
export function SpotifyConnect() {
  const status = useSpotifyStatus().data;
  const { connecting, signIn, error, start, cancel } = useSpotifyConnect();
  const [id, setId] = useState("");
  const [otherApp, setOtherApp] = useState(false);
  if (!status) return null;
  const problem = originProblem();
  if (problem) return <p className="rounded-lg bg-amber-500/10 px-3 py-2">{problem}</p>;

  if (connecting) {
    return (
      <div className="space-y-2">
        <p className="flex items-center gap-2">
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
          {signIn ? "Finish signing in in your browser." : "Opening Spotify…"}
        </p>
        {signIn?.browserError && <p className="rounded-lg bg-amber-500/10 px-3 py-2">Your browser didn&apos;t open. Copy the link and open it yourself.</p>}
        {signIn?.portNote && <p className="rounded-lg bg-amber-500/10 px-3 py-2">{signIn.portNote}</p>}
        {signIn && (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => copy(signIn.url, "Sign-in link copied")}>
              <Copy /> Copy sign-in link
            </Button>
            <Button variant="ghost" size="sm" onClick={cancel}>
              Cancel
            </Button>
          </div>
        )}
      </div>
    );
  }

  const failed = error && (
    <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2">
      {error}
    </p>
  );

  if (status.clientId && !otherApp) {
    return (
      <div className="space-y-3">
        {failed}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button onClick={() => void start()}>Connect Spotify</Button>
          <button type="button" onClick={() => setOtherApp(true)} className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">
            Use a different Client ID
          </button>
        </div>
      </div>
    );
  }

  const uri = redirectUri();
  const typed = id.trim();
  return (
    <div className="space-y-4">
      {failed}
      <ol className="space-y-4">
        <li className="space-y-2">
          <p className="font-medium">1. Create your Spotify app</p>
          <p className="text-muted-foreground">Any name and description will do. Tick Web API, and paste this as the redirect URI:</p>
          <button
            type="button"
            onClick={() => copy(uri, "Redirect URI copied")}
            aria-label="Copy redirect URI"
            className="flex w-full items-center gap-2 rounded-lg bg-muted px-2.5 py-2 text-left font-mono text-xs hover:bg-accent"
          >
            <span className="min-w-0 flex-1 break-all">{uri}</span>
            <Copy className="size-3.5 shrink-0 text-muted-foreground" />
          </button>
          <Button asChild variant="outline" size="sm">
            <a href={NEW_APP} target="_blank" rel="noopener noreferrer" onClick={() => void copy(uri, "Redirect URI copied. Paste it into Spotify's form.")}>
              Copy it and open Spotify <ExternalLink />
            </a>
          </Button>
        </li>
        <li className="space-y-2">
          <label htmlFor="spotify-client" className="block font-medium">
            2. Paste its Client ID
          </label>
          <Input
            id="spotify-client"
            value={id}
            placeholder="32 letters and numbers"
            autoComplete="off"
            spellCheck={false}
            className="font-mono"
            onChange={(e) => {
              setId(e.target.value);
              if (isClientId(e.target.value)) void start(e.target.value);
            }}
          />
          <p className="text-xs text-muted-foreground">
            {typed.length >= 32 && !isClientId(typed) ? "That isn't a Client ID. Copy it from your app's page on Spotify, not the client secret." : "Sign-in starts by itself."}
          </p>
        </li>
      </ol>
      <p className="text-xs text-muted-foreground">Spotify only lets Premium accounts create an app.</p>
    </div>
  );
}

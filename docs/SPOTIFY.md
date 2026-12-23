# Spotify integration (optional)

Open **Music** in the bottom left (Ctrl/⌘ Shift M).

**Without connecting:** paste a link to any song, album or playlist. It plays in Spotify's own
embedded player and is kept in a list for next time. Spotify may only play short
previews there; connect your account for full songs.

**Connected:** search, open your playlists and liked songs, pick a track, queue it, and control
playback on your Spotify devices. This uses the
Spotify Web API with **OAuth 2.0 Authorization Code + PKCE**, so there's no client secret and no
server. Each person uses their own Spotify app (client ID).

## Set up

The Music panel walks you through this (so does **Settings → Integrations**).

1. Click **Copy it and open Spotify**. Create an app there with any name, and select **Web API**.
2. Paste the **redirect URI**, which Skele just copied for you:

   - **Desktop app:** `http://127.0.0.1/callback`, with no port. Spotify then accepts
     whichever local port Skele listens on (it uses 43827, or a free port if something else
     has 43827). A redirect URI you added earlier as `http://127.0.0.1:43827/callback` keeps
     working as long as that port is free.
   - **Browser, local:** `http://127.0.0.1:3000/integrations/spotify/callback/`. Spotify
     rejects `localhost`, so open Skele at `127.0.0.1`.
   - **Browser, hosted:** HTTPS, for example
     `https://notes.example.com/integrations/spotify/callback/`.
3. Copy the app's **Client ID** into Skele. Sign-in starts by itself.
4. While your Spotify app is in development mode, add your Spotify account under
   **User Management** in the dashboard (up to 5 accounts).

> **The app owner needs Spotify Premium.** Since March 2026 Spotify only serves development-mode
> apps whose owner (the account that created the app in the developer dashboard) has an active
> Premium subscription. Otherwise sign-in succeeds but every request fails with "Active premium
> subscription required for the owner of the app", and Skele says so. The accounts that sign in
> can be Free or Premium. After the owner upgrades, Spotify can take a few hours to allow
> requests again. See Spotify's [quota modes](https://developer.spotify.com/documentation/web-api/concepts/quota-modes).

Scopes requested: `user-read-playback-state`, `user-modify-playback-state`,
`user-read-currently-playing`, `user-read-recently-played`, `playlist-read-private`,
`playlist-read-collaborative`, `user-library-read` (liked songs). If you connected before liked
songs were added, Skele asks you to connect again when you open them.

Whoever hosts or builds Skele can set `NEXT_PUBLIC_SPOTIFY_CLIENT_ID`; connecting is then one click.

## What works

- Search, playlists, liked songs, recently played, the queue, a device picker, and a small player
  under your pages or in the corner
- Picking a song inside a playlist keeps the rest of the playlist playing after it
- Play/pause, next/previous, seek, volume and switching devices. These **need Spotify Premium**,
  which is a Spotify rule. For Free accounts, picks play in
  Spotify's embedded player instead.
- **Seeking**: click or drag the progress bar (a bubble shows the time under the pointer), or
  focus it and use ← → (5 s; Shift for 15 s), Home and End.
- **Free accounts on Windows** (desktop app): play, pause, skip and seek in the Spotify app on
  this computer through Windows' media controls, no Premium or connection needed.
- If nothing is active, Skele starts on another open device. The desktop app opens Spotify on this
  computer if there is none.

## Privacy

- Tokens are stored only in the local app registry (IndexedDB). They're never included in
  backups or exports.
- Skele talks to `accounts.spotify.com` and `api.spotify.com` only after you connect, and to
  `open.spotify.com` only when you play a link or a Free account's pick.
- **Disconnect** removes the tokens. You can also revoke access at
  <https://www.spotify.com/account/apps/>.

## Limitations

- The desktop app signs in through your default browser: Skele listens on `127.0.0.1` only
  until the redirect arrives (or 5 minutes pass, or you click Cancel), then finishes the PKCE
  exchange itself. If the browser doesn't open, **Copy sign-in link** and paste it into any
  browser on the same computer.
- Playlist contents are up to Spotify: some playlists can be played but not listed.
- The desktop sign-in was verified with a live Spotify account on Windows (November 2026).
  Playback control hasn't been verified live yet. The PKCE flow, token refresh and error
  handling are covered by unit tests with mocked responses (`tests/unit/spotify.test.ts`).

# SONORA

An open-source player for your own music files, YouTube and YouTube Music. Everything plays inside the app, with glass panels and a glow that takes its colour from the cover art.

No accounts of its own, no tracking, no build step and no runtime dependencies. It runs without a server; an optional small relay lets every visitor search without an API key.

![SONORA playing a local file in the Dusk theme](docs/preview.png)

## What it does

- **Your files:** add MP3s (also M4A, FLAC, OGG, WAV where the browser supports them) by picking files, picking a folder or dropping them on the window. Reads titles, artists, albums and cover art from ID3 tags. Waveform seek bar and a spectrum display.
- **YouTube and YouTube Music:** paste a song, video or playlist link. Search with the site’s relay or your own API key. Connect a Google account to import your playlists and liked music.
- **One queue:** mix files and videos, shuffle, repeat, play next, save playlists, mark favourites.
- **Lyrics:** shows lyrics saved in a file's tags, and follows along when they are time-stamped (LRC).
- **Equaliser** for your own files, with presets. **Sleep timer** for everything.
- On Android, local music exposes track artwork, playback state, play/pause, previous/next and seek controls to the lock screen and notification media controls through the Media Session API.
- **Playlist order:** drag songs, or use Move up and Move down in a song's menu.
- **Five themes:** Dusk, Reef, Ember, Graphite and Daylight, with adjustable glow and glass blur.
- Keyboard shortcuts, desktop and phone layouts, installable as a web app.

## Run it

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm start
```

Open <http://localhost:5173>. There is nothing to install first.

Do not open `index.html` directly from disk: YouTube's player refuses to run without a web address.

## Connect YouTube

Pasting links works straight away. The rest needs your own free Google Cloud project.

### Search for everyone (relay, for a public site)

A website cannot hide a key, and [YouTube's developer policies](https://developers.google.com/youtube/terms/developer-policies) forbid putting API credentials in open-source code. The relay in `relay/worker.js` keeps your key on a server, so visitors never see or enter it.

This repository includes a Wrangler configuration, so you do not need to create or paste the Worker code in the dashboard.

1. Create a **new** API key in Google Cloud after rotating any key that has been exposed. Restrict it to **YouTube Data API v3**. The relay is server-side, so the key is stored as a Cloudflare secret, not in this repository or the app.
2. Install and authenticate Wrangler once:

   ```bash
   npx wrangler@latest login
   ```

3. From the repository root, deploy the Worker:

   ```bash
   npx wrangler@latest deploy
   ```

   The command prints your Worker URL, usually `https://sonora-search.<your-account-subdomain>.workers.dev`.
4. Store the new API key as an encrypted Worker secret. Run this command and paste the rotated key only when the CLI prompts for its value:

   ```bash
   npx wrangler@latest secret put YOUTUBE_API_KEY
   ```

5. Open `src/config.js` and set `searchRelay` to the exact Worker URL printed by Wrangler, with no trailing slash. Commit and push that one-line configuration change. The key itself must never be added to `src/config.js`, GitHub, or the Android app.

The included `wrangler.toml` allows the GitHub Pages origin `https://raviprakash-26.github.io` and local development at `http://localhost:5173`. Change `ALLOWED_ORIGINS` there if your published site uses a different origin. A relay on a custom domain also needs that domain in `connect-src` in `index.html`.

Everyone shares your quota (100 searches a day by default). The relay caches results where Cloudflare allows and limits heavy use, but its origin check cannot stop a determined script. Watch usage in the Google Cloud console.

### Search with your own key (no relay)

Leave `searchRelay` empty and each person adds their own key.


1. Open the [Google Cloud console](https://console.cloud.google.com/) and create a project.
2. Enable **YouTube Data API v3**.
3. Under **Credentials**, create an **API key**.
4. Restrict the key to the YouTube Data API v3 and to your site's address (`http://localhost:5173/*` while developing).
5. Paste it in **Settings → YouTube search**.

The default quota allows 100 searches a day, with a separate allowance of 10,000 units for other requests. See [Google's quota page](https://developers.google.com/youtube/data/determine_quota_cost).

### Your playlists (OAuth client ID)

1. In the same project, set up the OAuth consent screen. While it is in testing, add yourself as a test user.
2. Create an **OAuth client ID** of type **Web application**.
3. Add your site's address (for example `http://localhost:5173`) as an **Authorised JavaScript origin**.
4. Paste the ID in **Settings**, press **Save**, then **Connect Google account**.

Access is read-only (`youtube.readonly`). The token is kept in memory and forgotten when you close the tab. Offering sign-in to the public requires Google to verify your app.

YouTube Music has no official public API of its own. SONORA reaches it through YouTube: its links open here, its tracks are found by the "Music only" search, and playlists on your account are imported through the YouTube Data API. YouTube Music's own library, recommendations and uploads are not available.

## What YouTube playback will not do

These follow the [YouTube API developer policies](https://developers.google.com/youtube/terms/developer-policies) and [required minimum functionality](https://developers.google.com/youtube/terms/required-minimum-functionality). Please do not send pull requests that work around them.

| Not supported | Why |
| --- | --- |
| Audio-only YouTube playback, or covering the video | The player must stay visible and unobstructed, at least 200 × 200 |
| Background playback of YouTube | Videos pause when the tab is hidden and resume when you return |
| Downloading, MP3 conversion, offline YouTube | Not allowed |
| Removing ads or YouTube's logo and links | The embedded YouTube player is used unmodified. SONORA's bundled network filter does not guarantee removal of ads rendered inside that player. Clicking YouTube's own logo or title inside it can open youtube.com |

Some owners block embedding. SONORA says so and skips to the next track.

Your own audio files have none of these limits. The equaliser and lyrics apply to your files only.

## Android app

SONORA is distributed as **separate ABI-specific APKs** so Android phones do not download GeckoView's native libraries for other CPU architectures. Download the file matching your device from the [releases page](https://github.com/raviprakash-26/afterglow/releases):

- **SONORA-arm64-v8a** — recommended for most modern Android phones.
- **SONORA-armeabi-v7a** — for older 32-bit ARM phones.
- **SONORA-x86_64** — for Android emulators and compatible Intel devices.
- **SONORA.aab** — Android App Bundle for Google Play; Play generates device-specific APKs from it.

It needs Android 8.0 or newer (API 26). GeckoView and the AdGuard extension are packaged in SONORA; no separate browser or ad-blocker app is required. The native Android media-session bridge provides lock-screen and notification controls.

- **Signing:** add the repository secret `ANDROID_SIGNING_KEY` holding `password:base64-of-a-PKCS12-keystore` (key alias `sonora`). Without it, CI publishes test-signed APKs.
- **Bundled AdGuard:** the Android workflow builds the pinned AdGuard Firefox Mobile source, skips only its optional first-run browser-tab onboarding page (default filter installation remains enabled), and uses GeckoView native messaging to confirm the filtering engine starts with active rules. The emulator test now checks the engine's nonzero rule count, not just extension installation.
- **Storage migration:** GeckoView has its own browser profile. Tracks imported into the previous Chrome/TWA storage are not copied automatically; re-import original audio files after installing this version.
- **New version:** raise both numbers in `android/version.properties` and push.

## Publish it

The app is static files. Host the folder on any HTTPS host. For GitHub Pages: push the repository, then under **Settings → Pages** choose **GitHub Actions** as the source. The included workflow does the rest. Add your published address to your API key restriction and OAuth origins.

If you publish a copy for other people, you are the API client under YouTube's terms: add your own privacy policy and read the policies above.

## Where data lives

Music files are copied into the browser's IndexedDB, along with playlists and the queue. Settings, including any API key and client ID you enter, are in localStorage. Clearing the site's data removes all of it, so keep your original files. YouTube details older than 30 days are refreshed or cleared.

## Project layout

```
index.html            page shell and security policy
styles/               themes.css (colours) and app.css (layout, glass, glow)
src/core/             queue, ID3 reader, link parser, storage, library
src/players/          local audio engine, YouTube engine, shared controller
src/services/         YouTube Data API and Google sign-in
src/ui/               player, track rows, views
tests/                unit tests (npm test)
```

## Known limits

- Tested in Chromium. Firefox, Safari and real phones still need testing; some phones may stop local audio when the screen locks.
- Lyrics, cover art and text tags are read from ID3 only. Other formats play but take their names from the file name.
- The bundled fonts cover Latin text. Other scripts, such as Tamil, use your system font.

## Licence

Code: [GPL-3.0](LICENSE). The Android package includes AdGuard Browser Extension (GPL-3.0) and GeckoView (MPL-2.0); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Font assets retain their SIL Open Font License notices in `assets/fonts/`.

SONORA is an independent project and is not affiliated with or endorsed by YouTube or Google.

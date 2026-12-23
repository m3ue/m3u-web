# M3U Web: comparison and plan

M3U Editor's in-app player and the M3U TV web build play streams in the browser the same way: hls.js for HLS, mpegts.js for MPEG-TS,
Mediabunny for MKV and live AC-3 audio. Until now each kept its own copy of that engine. This package is the one copy both use.

## What the two copies had (December 2026)

Compared line by line: M3U TV's `web/mkv_player.mjs`, `web/live_audio_filter.mjs`, `web/mediabunny_coders.mjs` and
`lib/playback/web_video_backend_web.dart` against M3U Editor's `resources/js/components/player/engine.ts` and `mediabunny/`.

### MKV player (`mkv_player.mjs` / `mkv.ts`)

The same algorithm in both: the buffer budget and read-ahead sizing, copy sessions restarted at the keyframe before a seek, the
`QuotaExceededError` handling, eviction of ranges the playhead left, the audio track choice and the AAC conversion.

| Only in M3U TV                                                   | Only in M3U Editor                                                               |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `{ audio: false }`: plays the video alone (diagnostics)          | Types                                                                            |
| The host's error callback is wrapped, so it can't break teardown | A track without a decoder config adds no `{ decoderConfig: undefined }` metadata |
| A failed open still returns a `destroy()`                        | A track without a codec is skipped before the decoder lookup                     |
| Starts at a resume position                                      |                                                                                  |
| Extensions loaded by URL through `index.html`'s import map       | Extensions loaded through the bundler                                            |

### Live AC-3 filter (`live_audio_filter.mjs` / `live-audio.ts`)

The same algorithm in both: PAT and PMT parsing, the PMT rewritten with the AC-3 track relabeled as AAC and other audio dropped,
AC-3 and E-AC-3 frame parsing, the encoder restarted on a timestamp jump, and the AAC written back as PES packets.

Only in M3U Editor: a clear error when no decoder registered (M3U TV would throw `new undefined`), a guard for a response without a
body, and a guard for a PMT PID not seen yet. M3U TV reads mpegts.js from `window.mpegts`; the editor imports it.

### The orchestration (`web_video_backend_web.dart` / `engine.ts`)

This is where the two had drifted.

| Area                      | M3U TV web                                                                                                                                                             | M3U Editor                                                                                                                               |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Picking a player          | Probes the URL (a GET, headers only) and goes by `Content-Type`, so a live `.m3u8` redirected to raw MPEG-TS plays through mpegts.js                                   | Trusts the format the server gave, else the URL                                                                                          |
| HLS config                | `enableWorker` and `lowLatencyMode: true` for everything, VOD included                                                                                                 | Buffers, timeouts and retries tuned for live and for VOD                                                                                 |
| HLS errors                | A fatal error is reported; no recovery                                                                                                                                 | `startLoad()` on a network error, `recoverMediaError()` on a media error, native playback after 401 or 403 segments or 3 failed segments |
| MPEG-TS config            | `enableWorker` and `liveBufferLatencyChasing` sit in the media data source (the first argument), which mpegts.js doesn't read options from, so they look to be ignored | Worker, stash buffer, latency chasing off and source buffer cleanup in the config                                                        |
| AC-3 retry                | Live streams only                                                                                                                                                      | Any MPEG-TS                                                                                                                              |
| Native files              | Waits for metadata or an error (30 s) so a failure is a load error                                                                                                     | The player component reads the element's `error`                                                                                         |
| Stream details            | An engine label                                                                                                                                                        | Resolution, codecs, channels, bitrate and frame rate                                                                                     |
| Messages                  | English, with the In-App Player Transcoding hint, plus codes                                                                                                           | Translated strings                                                                                                                       |
| hls.js                    | 1.7.3                                                                                                                                                                  | 1.7.5                                                                                                                                    |
| Audio and subtitle tracks | `setAudioTrack` and `setSubtitleTrack` are empty                                                                                                                       | None                                                                                                                                     |

Neither has subtitles or track switching in the browser. M3U TV's subtitles (embedded and online) are mpv's, on the native builds.

## What this package is

The engine with no UI, usable from React and from Dart through JS interop:

- The editor's orchestration (its HLS tuning and recovery, its MPEG-TS config, its stream details), with errors as codes the apps word
  and translate themselves.
- The editor's typed MKV player and live AC-3 filter, with M3U TV's additions: the video-only option, the guarded callback and the start
  position.
- M3U TV's probe (`probeStreamKind`, `streamKindForResponse`), with its tests.
- One loader for the FFmpeg coders, and the coder shim applied in this package's build, so the apps need no import map or Vite resolver.
- hls.js, mpegts.js and Mediabunny bundled in at pinned versions: the apps take the engine's versions from this package. The first load
  is the engine with hls.js and mpegts.js (861 kB, 245 kB gzipped); MKV playback and the coders are chunks loaded on first use.

Checked in Chrome with `npm run demo`: MP4, HLS, MPEG-TS with AAC, MPEG-TS with AC-3 (rejected by MSE, then converted), MKV with AAC,
MKV with 5.1 AC-3 (converted), start positions for HLS, MP4 and MKV, and an MKV seek past the buffer.

## Plan

### 1. The package (done)

This repo: the engine, its tests, the demo page and the build. Next, the GitHub repo (`m3ue/m3u-web`), its CI and the first release
(`v0.1.0`).

### 2. M3U Editor uses it

No change in behavior is expected.

- Depend on the npm package, pinned to an exact version: `"@m3ue/web": "0.1.0"`. The lockfile pins its integrity.
- `video-player.tsx` calls `attachStream(video, { url, format, live }, callbacks)` and words the error codes with `__()`. The existing
  `lang/*.json` keys cover them, and the engine label (`engineLabel`) gets the `:codec to AAC` wording it has today.
- Delete `components/player/engine.ts` and `components/player/mediabunny/`, the coder shim and `optimizeDeps.exclude` in
  `vite.config.ts`, and the hls.js, mpegts.js and Mediabunny dependencies.
- Update the player paragraph in `AGENTS.md`.
- Check: `tools/ci.sh`, and play a channel (HLS and MPEG-TS), an episode and an MKV recording.

### 3. M3U TV's web build uses it

This changes how M3U TV's web build plays HLS and MPEG-TS (the editor's tuning and recovery), so it gets its own test pass.

- `scripts/fetch-web-assets.sh` downloads the release tarball (version and SHA-256 pinned) and unpacks its `dist/` into
  `web/m3u-web/`, in place of the hls.js, mpegts.js and Mediabunny downloads.
- Delete `web/mkv_player.mjs`, `web/live_audio_filter.mjs`, `web/mediabunny_coders.mjs` and the import map in `web/index.html`.
- `web_video_backend_web.dart` loads `m3u-web/standalone.js` as a module and calls `M3uWeb.attachKind` (after its own probe, or
  `M3uWeb.probeStreamKind`), in place of its hls.js, mpegts.js, MKV and live audio interop. It keeps its own `<video>` events, the
  native load wait, the `proxy=true&player=true` parameters and its messages (with the transcode hint), keyed by the error codes.
- The license notices test points at `web/m3u-web/licenses/`.
- What changes for viewers: HLS VOD is no longer in low-latency mode, HLS recovers from network and media errors, the MPEG-TS options
  take effect, and a non-live MPEG-TS with AC-3 gets the audio conversion.

### 4. Tracks and subtitles, once, for both

In the package, in this order:

1. A track API: `Attached` gains `tracks()`, `setAudioTrack(id)` and `setSubtitleTrack(id)`, with an `onTracks` callback. Done in
   0.3.0.
2. HLS audio and subtitle tracks, which hls.js already exposes, and the native element's own. Done in 0.3.0.
3. External subtitles: an SRT or WebVTT URL, converted to WebVTT and added as a `<track>`. This brings M3U TV's online subtitles to its
   web build. Done in 0.3.0.
4. MKV audio tracks: start a new copy session with the picked track. Done in 0.3.0.
5. MKV embedded subtitles: blocked. Mediabunny 1.65 reads only video and audio tracks (it has no input subtitle track), so there are
   no packets to read. Revisit when it does.

DVB and teletext subtitles in live MPEG-TS are out of scope: mpegts.js doesn't read them.

Then the editor's player draws a track menu, and M3U TV's `setAudioTrack` and `setSubtitleTrack` call into the package.

## Releasing

- Semantic versions, `0.x` while the API settles.
- A `v*` tag runs `.github/workflows/release.yml`: it checks the tag matches `package.json`, runs the checks, packs the package,
  publishes that tarball to npm (with provenance, through npm's trusted publishing; a version with a `-` goes out under the `next`
  tag) and attaches the same tarball and its `.sha256` to a GitHub release.
- The apps move to a new version by bumping `@m3ue/web` (the editor) or the pinned version and hash (M3U TV).

## Open decisions

- Whether M3U TV keeps its Dart probe or calls the package's.

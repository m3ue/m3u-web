# M3U Web

The browser playback engine that M3U Editor's in-app player and the M3U TV web app share. It plays a stream on a plain `<video>` element:

- HLS through hls.js (or Safari's own), tuned for live and for VOD, recovering from network and media errors.
- MPEG-TS through mpegts.js. When the browser turns down a stream's AC-3 audio, it plays again with the audio converted to AAC in the
  browser.
- MKV through Mediabunny: its packets copied into fragmented MP4 without a server transcode, seekable across the whole title, with AC-3,
  E-AC-3, DTS and TrueHD audio converted to AAC.
- Anything else natively.

It has no UI. The app draws the controls, follows the video element's own events and words the errors.

See [docs/plan.md](docs/plan.md) for how it came out of the two apps and what comes next.

## Use it

### With a bundler (M3U Editor)

```sh
npm install @m3ue/web
```

```ts
import { attachStream, engineLabel, type StreamDetails } from '@m3ue/web';

const attached = attachStream(
    video,
    { url: item.url, format: item.format, live: true },
    {
        onReady: () => video.play().catch(() => {}),
        onError: (error) => showError(error.code, error.detail),
        onDetails: (details) => mergeDetails(details),
    },
);

// Later
attached.destroy();
```

### Without one (the M3U TV web build)

Serve `dist/` and load `standalone.js` as a module. It defines `window.M3uWeb`, which has every export of the package:

```html
<script type="module" src="m3u-web/standalone.js"></script>
```

```js
const kind = await M3uWeb.probeStreamKind(url, live);
const attached = M3uWeb.attachKind(kind, video, { url, live, startSeconds }, callbacks);
```

The chunks load relative to `standalone.js`, so `dist/` can sit at any path.

## API

- `attachStream(video, options, callbacks)`: picks the player from `options.format` (`hls`, `m3u8`, `ts`, `mpegts`, `mkv`), else the
  URL's extension, and attaches the stream. Returns `{ destroy(), tracks(), setAudioTrack(id), setSubtitleTrack(id) }`.
- `attachKind(kind, video, options, callbacks)`: the same with the player already picked.
- `probeStreamKind(url, live, init?)`: asks the server which player a stream needs (a GET whose body it cancels once the headers are in).
  `streamKindForResponse` and `streamKindForFormat` are the rules it and `attachStream` use.
- `codecName(codec)`, `engineLabel(details)`: English display names.

`options`: `url`, `live`, `format`, `startSeconds` (recordings and titles), `subtitles` (subtitle files, `{ url, label?, language? }`,
SRT or WebVTT) and `mkvAudio: false` (play an MKV's video alone, for diagnostics).

`callbacks`:

- `onReady()`: the stream is attached and has media.
- `onDetails(details)`: what's been learned so far (`engine`, `audioConverted`, `resolution`, `videoCodec`, `audioCodec`,
  `audioChannels`, `bitrate`, `framerate`). Merge each call into the last.
- `onError({ code, message, detail })`: `code` is one of `unsupported_video`, `unsupported_audio`, `unsupported_format`, `no_video`,
  `unreadable`, `hls_unsupported`, `hls`, `mpegts` and `failed` (see `src/types.ts`). `message` is an English fallback. A stream
  that falls back to native playback reports its errors on the `<video>` element, as a native one does.
- `onTracks({ audio, subtitles, audioId, subtitleId })` (optional): the tracks and the picked ones, whenever either changes. Each
  track is `{ id, label, language?, codec?, channels? }`; a null `subtitleId` is subtitles off.

### Tracks

Pick with `setAudioTrack(id)` and `setSubtitleTrack(id)` (null turns subtitles off), using the ids `onTracks` gave. Where they come
from:

| Engine            | Audio                                                  | Subtitles                    |
| ----------------- | ------------------------------------------------------ | ---------------------------- |
| HLS (hls.js)      | The audio renditions                                   | The WebVTT renditions        |
| MKV               | Each track that plays, as it is or converted to AAC    | None (Mediabunny reads none) |
| MPEG-TS           | None                                                   | None                         |
| Native and Safari | The element's audio tracks, where the browser has them | Its subtitle text tracks     |

The `subtitles` files are offered beside these for every engine. Subtitles show as the element's own text tracks, so style them with
`video::cue`.

The engine leaves the video element's own `error`, `playing` and `waiting` events, and calling `play()`, to the app.

## Develop

Node 22.18 or 24.11 and later.

```sh
npm install
npm test             # Vitest
npm run typecheck
npm run build        # dist/: the ES modules, their types and the bundled libraries' licenses
npm run ci           # all of the above, plus the format check
```

### The demo page

`npm run demo:media` makes a minute of test media in each format the engine plays, and files with several audio tracks (each a
different tone) and subtitles (needs ffmpeg with libx264 and libopus). Then `npm run build`
and `npm run demo` serve the demo at http://localhost:5199/demo/. It plays them through `dist/standalone.js`, as the M3U TV web build
does, and logs what the engine reports.

### Release

Bump `version` in `package.json`, add the release to `CHANGELOG.md`, then push a `v<version>` tag. The release workflow publishes
the package to npm through npm's trusted publishing (no token: the workflow's OIDC identity is the credential) and attaches the same
`m3ue-web-<version>.tgz` and its `.sha256` to a GitHub release. A version with a `-` (`0.2.0-beta.1`) goes to npm's `next` tag.

## License

[MPL 2.0](LICENSE): changes to this package's own files are shared under the same license, and the apps that use it keep their own
licenses (M3U TV is GPLv3, which MPL 2.0 is compatible with, and M3U Editor is CC BY-NC-SA 4.0). The MPL's Exhibit A notice, which
covers every file in this repository:

> This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not distributed with this
> file, You can obtain one at https://mozilla.org/MPL/2.0/.

The libraries bundled into `dist/` keep their own licenses, which ship in `dist/licenses/`: hls.js and mpegts.js are Apache 2.0,
Mediabunny is MPL 2.0 and its FFmpeg coders are LGPL 2.1.

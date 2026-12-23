# Changelog

## 0.3.0 (unreleased)

- Tracks: `Attached` has `tracks()`, `setAudioTrack(id)` and `setSubtitleTrack(id | null)`, and the new `onTracks` callback reports
  the tracks whenever they or the picked ones change. Each track has an English `label` (`English (AC-3, 5.1)`), and its `language`,
  `codec` and `channels` for apps that word their own.
- HLS: audio renditions and WebVTT subtitles through hls.js. Native playback (and Safari's HLS): the element's audio tracks, where the
  browser lists them, and its subtitle and caption tracks.
- MKV: every audio track that plays, as it is or converted to AAC, can be picked. The copy restarts at the playhead with that track,
  moving the SourceBuffer to its codec when it differs.
- Subtitle files: the new `subtitles` option takes SRT or WebVTT URLs, offered beside the stream's own tracks for every engine.
  Each loads when first picked and shows as the element's own text track; one that fails to load turns off with a console warning.
- `codecName` names RFC 6381 codec ids (`mp4a`, `avc1`, `hvc1`, `ec-3`).

## 0.2.0 (2026-12-23)

- HLS: a stream hls.js can't recover is reported as the new `hls` error code (`detail` is hls.js's, `manifestLoadError`) instead of retrying forever. A manifest that fails to load is reported at once; a fatal network error is retried once after the last fragment loaded, and a fatal media error twice after playback last resumed.
- HLS: the fallback to native playback after three fragment load errors, or a 401 or 403 on a fragment, now happens: the check compared hls.js's `fragLoadError` with `FRAG_LOAD_ERROR` and never matched.
- MPEG-TS: an `mpegts` error's `detail` names mpegts.js's error type too (`NetworkError: HttpStatusCodeInvalid`).

## 0.1.1 (2026-12-22)

- Every built file starts with a license notice: the package's MPL-2.0 license and source, and the libraries it bundles (hls.js and mpegts.js, Apache-2.0; Mediabunny, MPL-2.0; FFmpeg, LGPL-2.1), whose licenses ship in `dist/licenses`. Minifiers that keep `/*!` comments keep it.

## 0.1.0 (2026-12-22)

The engine from M3U Editor's in-app player and the M3U TV web build, in one package:

- HLS, MPEG-TS, MKV and native playback (`attachStream`, `attachKind`), with M3U Editor's HLS tuning and recovery and MPEG-TS config.
- Live AC-3 and E-AC-3 converted to AAC for MPEG-TS, and AC-3, E-AC-3, DTS and TrueHD for MKV.
- M3U TV's stream probe (`probeStreamKind`).
- Errors as codes, and a start position for recordings and titles.

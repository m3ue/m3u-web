# Changelog

## 0.1.1 (2026-12-22)

- Every built file starts with a license notice: the package's MPL-2.0 license and source, and the libraries it bundles (hls.js and mpegts.js, Apache-2.0; Mediabunny, MPL-2.0; FFmpeg, LGPL-2.1), whose licenses ship in `dist/licenses`. Minifiers that keep `/*!` comments keep it.

## 0.1.0 (2026-12-22)

The engine from M3U Editor's in-app player and the M3U TV web build, in one package:

- HLS, MPEG-TS, MKV and native playback (`attachStream`, `attachKind`), with M3U Editor's HLS tuning and recovery and MPEG-TS config.
- Live AC-3 and E-AC-3 converted to AAC for MPEG-TS, and AC-3, E-AC-3, DTS and TrueHD for MKV.
- M3U TV's stream probe (`probeStreamKind`).
- Errors as codes, and a start position for recordings and titles.

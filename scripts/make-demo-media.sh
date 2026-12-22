#!/bin/bash
# Makes the demo page's test media in demo/media/ (not committed): a minute of test pattern and
# tone in each container and audio codec the engine handles. Needs ffmpeg with libx264.
#
# Usage: scripts/make-demo-media.sh   (from the repo root)
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=demo/media
mkdir -p "$OUT/hls"

SRC=(-f lavfi -i "testsrc2=size=1280x720:rate=30:duration=60" -f lavfi -i "sine=frequency=440:sample_rate=48000:duration=60")
VIDEO=(-c:v libx264 -preset veryfast -pix_fmt yuv420p -g 60 -keyint_min 60 -sc_threshold 0)

ffmpeg -hide_banner -loglevel error -y "${SRC[@]}" "${VIDEO[@]}" -c:a aac -ac 2 "$OUT/aac.mp4"
ffmpeg -hide_banner -loglevel error -y "${SRC[@]}" "${VIDEO[@]}" -c:a aac -ac 2 "$OUT/aac.mkv"
ffmpeg -hide_banner -loglevel error -y "${SRC[@]}" "${VIDEO[@]}" -c:a ac3 -ac 6 -b:a 384k "$OUT/ac3-5.1.mkv"
ffmpeg -hide_banner -loglevel error -y "${SRC[@]}" "${VIDEO[@]}" -c:a aac -ac 2 -f mpegts "$OUT/aac.ts"
ffmpeg -hide_banner -loglevel error -y "${SRC[@]}" "${VIDEO[@]}" -c:a ac3 -ac 2 -b:a 192k -f mpegts "$OUT/ac3.ts"
ffmpeg -hide_banner -loglevel error -y "${SRC[@]}" "${VIDEO[@]}" -c:a aac -ac 2 \
    -f hls -hls_time 4 -hls_playlist_type vod -hls_segment_filename "$OUT/hls/segment-%03d.ts" "$OUT/hls/index.m3u8"
echo "Demo media ready in $OUT/."

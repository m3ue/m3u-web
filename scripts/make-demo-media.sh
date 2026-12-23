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

# Tracks: subtitles as SRT and WebVTT (a cue every five seconds), and three audio tracks of
# different tones: English AAC, German AC-3 5.1 (converted for MSE) and French Opus
{
    for i in $(seq 0 11); do
        printf '%d\n00:00:%02d,000 --> 00:00:%02d,500\nSubtitle cue %d (SRT)\n\n' $((i + 1)) $((i * 5)) $((i * 5 + 4)) $((i + 1))
    done
} >"$OUT/subtitles.srt"
{
    printf 'WEBVTT\n\n'
    for i in $(seq 0 11); do
        printf '00:00:%02d.000 --> 00:00:%02d.500\nUntertitel %d (WebVTT)\n\n' $((i * 5)) $((i * 5 + 4)) $((i + 1))
    done
} >"$OUT/subtitles.vtt"
TONES=(-f lavfi -i "sine=frequency=660:sample_rate=48000:duration=60" -f lavfi -i "sine=frequency=880:sample_rate=48000:duration=60")
ffmpeg -hide_banner -loglevel error -y "${SRC[@]}" "${TONES[@]}" -map 0:v -map 1:a -map 2:a -map 3:a "${VIDEO[@]}" \
    -c:a:0 aac -ac:a:0 2 -c:a:1 ac3 -ac:a:1 6 -b:a:1 384k -c:a:2 libopus -ac:a:2 2 \
    -metadata:s:a:0 language=eng -metadata:s:a:1 language=ger -metadata:s:a:2 language=fre -metadata:s:a:2 title=Commentary \
    "$OUT/tracks.mkv"
ffmpeg -hide_banner -loglevel error -y "${SRC[@]}" "${TONES[@]}" -map 0:v -map 1:a -map 2:a "${VIDEO[@]}" -c:a aac -ac 2 \
    -metadata:s:a:0 language=eng -metadata:s:a:1 language=ger "$OUT/tracks.mp4"
mkdir -p "$OUT/hls-tracks"
ffmpeg -hide_banner -loglevel error -y "${SRC[@]}" "${TONES[@]}" -i "$OUT/subtitles.vtt" \
    -map 0:v -map 1:a -map 2:a -map 4:s "${VIDEO[@]}" -c:a aac -ac 2 -c:s webvtt \
    -f hls -hls_time 4 -hls_playlist_type vod -master_pl_name index.m3u8 \
    -var_stream_map "v:0,s:0,agroup:audio,sgroup:subs,sname:Deutsch,language:ger a:0,agroup:audio,language:eng,name:English,default:yes a:1,agroup:audio,language:ger,name:German" \
    -hls_segment_filename "$OUT/hls-tracks/%v-%03d.ts" "$OUT/hls-tracks/%v.m3u8"
# ffmpeg names the renditions audio_N
sed -i.bak -e 's/NAME="audio_1"/NAME="English"/' -e 's/NAME="audio_2"/NAME="Deutsch"/' "$OUT/hls-tracks/index.m3u8"
rm "$OUT/hls-tracks/index.m3u8.bak"
echo "Demo media ready in $OUT/."

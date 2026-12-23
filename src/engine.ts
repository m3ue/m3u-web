import Hls from 'hls.js';
import mpegts from 'mpegts.js';

import { absolute, streamKindForFormat } from './detect';
import { codecName, errorMessage, playbackError } from './details';
import { makeTrack, nativeTracks, type TrackControl, TrackHub } from './tracks';
import type { Attached, AttachOptions, Callbacks, StreamKind } from './types';

/** What each player hands back; the tracks go through the hub. */
type Player = { destroy: () => void };

/**
 * Attaches a stream to a video element: HLS through hls.js (or Safari's own), MPEG-TS through
 * mpegts.js (converting AC-3 audio to AAC when the browser can't play it), a recorded MKV through
 * Mediabunny, anything else natively. The host keeps the video element's own events (playing,
 * pause, its `error`) and decides when to call `play()`.
 */
export function attachStream(video: HTMLVideoElement, options: AttachOptions, callbacks: Callbacks): Attached {
    const url = absolute(options.url);
    return attachKind(streamKindForFormat(url, options.format, options.live), video, { ...options, url }, callbacks);
}

/** `attachStream` with the player already picked (from `probeStreamKind`, say). */
export function attachKind(kind: StreamKind, video: HTMLVideoElement, options: AttachOptions, callbacks: Callbacks): Attached {
    const url = absolute(options.url);
    const start = !options.live && options.startSeconds && options.startSeconds > 0 ? options.startSeconds : 0;
    const hub = new TrackHub(
        video,
        (options.subtitles ?? []).map((subtitle) => ({ ...subtitle, url: absolute(subtitle.url) })),
        callbacks.onTracks,
    );
    const player = attachPlayer(kind, video, url, options, start, callbacks, hub);
    // The external subtitles are there from the start
    hub.changed();
    return {
        destroy: () => {
            player.destroy();
            hub.destroy();
        },
        tracks: () => hub.tracks(),
        setAudioTrack: (id) => hub.setAudioTrack(id),
        setSubtitleTrack: (id) => hub.setSubtitleTrack(id),
    };
}

function attachPlayer(
    kind: StreamKind,
    video: HTMLVideoElement,
    url: string,
    options: AttachOptions,
    start: number,
    callbacks: Callbacks,
    hub: TrackHub,
): Player {
    switch (kind) {
        case 'hls':
            return attachHls(video, url, options.live, start, callbacks, hub);
        case 'mpegts':
            return withStart(video, start, attachMpegTs(video, url, options.live, callbacks, hub));
        case 'mkv':
            return attachMkv(video, url, start, options.mkvAudio !== false, callbacks, hub);
        case 'native':
            return withStart(video, start, attachNative(video, url, callbacks, hub));
    }
}

/** Seeks to `start` once the source has its metadata. */
function withStart(video: HTMLVideoElement, start: number, attached: Player): Player {
    if (!start) return attached;
    const seek = () => {
        video.currentTime = start;
    };
    video.addEventListener('loadedmetadata', seek, { once: true });
    return {
        destroy: () => {
            video.removeEventListener('loadedmetadata', seek);
            attached.destroy();
        },
    };
}

/**
 * An MKV's packets copied into fragmented MP4 in the browser (`mediabunny/mkv-player.ts`), so it
 * plays and seeks like any file without a transcode. Mediabunny loads with the first MKV.
 */
function attachMkv(video: HTMLVideoElement, url: string, start: number, audio: boolean, callbacks: Callbacks, hub: TrackHub): Player {
    callbacks.onDetails({ engine: 'mkv' });
    let destroyed = false;
    let playback: { destroy: () => void } | null = null;
    const detailsFor = (switched: { audioCodec: string | null; audioConverted: boolean }) =>
        callbacks.onDetails({ audioCodec: codecName(switched.audioCodec), audioConverted: switched.audioConverted });
    void import('./mediabunny/mkv-player').then(
        async ({ openMkv }) => {
            if (destroyed) return;
            const opened = await openMkv(video, url, start, (message) => callbacks.onError(playbackError('failed', message)), { audio });
            if ('error' in opened) {
                if (!destroyed) callbacks.onError(playbackError(opened.error.code ?? 'failed', opened.error.message));
                return;
            }
            if (destroyed) {
                opened.destroy();
                return;
            }
            playback = opened;
            // The copy starts at `start`, but the element doesn't move there by itself
            if (start) video.currentTime = start;
            callbacks.onDetails({
                videoCodec: codecName(opened.videoCodec),
                audioCodec: codecName(opened.audioCodec),
                audioConverted: opened.audioConverted,
            });
            hub.setEngine({
                get: () => ({ audio: opened.audioTracks, audioId: opened.audioId(), subtitles: [], subtitleId: null }),
                setAudio: (id) => {
                    void opened.switchAudio(id).then((switched) => {
                        if (destroyed || !switched) return;
                        hub.changed();
                        detailsFor(switched);
                    });
                    hub.changed();
                },
                setSubtitle: () => {},
            });
            callbacks.onReady();
        },
        (error: unknown) => callbacks.onError(playbackError('failed', errorMessage(error))),
    );
    return {
        destroy: () => {
            destroyed = true;
            playback?.destroy();
        },
    };
}

function attachNative(video: HTMLVideoElement, url: string, callbacks: Callbacks, hub: TrackHub): Player {
    callbacks.onDetails({ engine: 'native' });
    video.src = url;
    return nativeCleanup(video, hub);
}

/** The element's own tracks, and its source let go on destroy. */
function nativeCleanup(video: HTMLVideoElement, hub: TrackHub): Player {
    const tracks = nativeTracks(video, hub);
    hub.setEngine(tracks.control);
    return {
        destroy: () => {
            tracks.destroy();
            video.pause();
            video.removeAttribute('src');
            video.load();
        },
    };
}

// Fatal errors hls.js may recover from before the stream is reported failed: network ones
// since the last fragment loaded, media ones since playback last resumed
const MAX_NETWORK_RECOVERIES = 1;
const MAX_MEDIA_RECOVERIES = 2;

function attachHls(video: HTMLVideoElement, url: string, live: boolean, start: number, callbacks: Callbacks, hub: TrackHub): Player {
    if (!Hls.isSupported()) {
        if (video.canPlayType('application/vnd.apple.mpegurl')) {
            callbacks.onDetails({ engine: 'hls-native' });
            video.src = url;
            return withStart(video, start, nativeCleanup(video, hub));
        }
        callbacks.onError(playbackError('hls_unsupported'));
        return { destroy: () => {} };
    }
    callbacks.onDetails({ engine: 'hls' });
    const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: live,
        startPosition: start || -1,
        backBufferLength: live ? 90 : 30,
        maxBufferLength: live ? 30 : 60,
        maxMaxBufferLength: live ? 600 : 120,
        maxBufferSize: 60 * 1000 * 1000,
        maxBufferHole: 0.5,
        liveSyncDurationCount: live ? 3 : undefined,
        liveMaxLatencyDurationCount: live ? 6 : undefined,
        liveDurationInfinity: live,
        manifestLoadingTimeOut: live ? 10000 : 15000,
        manifestLoadingMaxRetry: live ? 3 : 4,
        manifestLoadingRetryDelay: live ? 1000 : 1500,
        levelLoadingTimeOut: live ? 10000 : 15000,
        levelLoadingMaxRetry: 4,
        levelLoadingRetryDelay: live ? 1000 : 1500,
        fragLoadingTimeOut: live ? 20000 : 30000,
        fragLoadingMaxRetry: 6,
        fragLoadingRetryDelay: live ? 1000 : 1500,
    });
    let fallback: Player | null = null;
    let fragmentErrors = 0;
    let networkRecoveries = 0;
    let mediaRecoveries = 0;
    let failed = false;
    const fail = (detail: string) => {
        if (failed) return;
        failed = true;
        hls.stopLoad();
        callbacks.onError(playbackError('hls', detail));
    };
    const recovered = () => {
        mediaRecoveries = 0;
    };
    video.addEventListener('playing', recovered);
    const toNative = () => {
        hls.destroy();
        fallback = withStart(video, start, attachNative(video, url, callbacks, hub));
    };
    hub.setEngine(hlsTracks(hls));
    for (const event of [
        Hls.Events.MANIFEST_PARSED,
        Hls.Events.AUDIO_TRACKS_UPDATED,
        Hls.Events.AUDIO_TRACK_SWITCHED,
        Hls.Events.SUBTITLE_TRACKS_UPDATED,
        Hls.Events.SUBTITLE_TRACK_SWITCH,
    ] as const) {
        hls.on(event, hub.changed);
    }
    hls.loadSource(url);
    hls.attachMedia(video);
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
        const level = hls.levels[hls.currentLevel] ?? hls.levels[0];
        if (level) {
            callbacks.onDetails({
                resolution: level.width && level.height ? `${level.width}x${level.height}` : undefined,
                bitrate: level.bitrate,
                framerate: level.frameRate,
                videoCodec: level.videoCodec?.split('.')[0],
                audioCodec: level.audioCodec?.split('.')[0],
            });
        }
        callbacks.onReady();
    });
    hls.on(Hls.Events.FRAG_LOADED, () => {
        fragmentErrors = 0;
        networkRecoveries = 0;
    });
    hls.on(Hls.Events.LEVEL_SWITCHED, (_, data) => {
        const level = hls.levels[data.level];
        if (level) {
            callbacks.onDetails({ resolution: `${level.width}x${level.height}`, bitrate: level.bitrate, framerate: level.frameRate });
        }
    });
    hls.on(Hls.Events.ERROR, (_, data) => {
        if (failed || fallback) return;
        const code = data.response?.code;
        const fragmentError = data.details === Hls.ErrorDetails.FRAG_LOAD_ERROR || data.details === Hls.ErrorDetails.FRAG_LOAD_TIMEOUT;
        // Segments the browser may not fetch through hls.js play natively instead
        if ((code === 401 || code === 403) && fragmentError) {
            toNative();
            return;
        }
        if (data.fatal) {
            if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
                // hls.js has already retried the request itself. Without a manifest there's
                // nothing for startLoad() to resume, so that fails at once
                if (hls.levels.length === 0 || ++networkRecoveries > MAX_NETWORK_RECOVERIES) {
                    fail(data.details);
                    return;
                }
                hls.startLoad();
            } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
                if (++mediaRecoveries > MAX_MEDIA_RECOVERIES) {
                    fail(data.details);
                    return;
                }
                hls.recoverMediaError();
            } else {
                toNative();
            }
        } else if (fragmentError && ++fragmentErrors >= 3) {
            toNative();
        }
    });
    return {
        destroy: () => {
            video.removeEventListener('playing', recovered);
            if (fallback) {
                fallback.destroy();
            } else {
                // hls.js tears its MediaSource down itself; a load() here would race it
                hls.destroy();
                video.removeAttribute('src');
            }
        },
    };
}

/** hls.js's renditions: ids are indexes into its lists, and subtitle track -1 is off. */
function hlsTracks(hls: Hls): TrackControl {
    return {
        get: () => ({
            audio: hls.audioTracks.map((track, i) =>
                makeTrack(String(i), i, {
                    name: track.name,
                    language: track.lang,
                    codec: track.audioCodec?.split('.')[0],
                    channels: track.channels ? Number.parseInt(track.channels, 10) : undefined,
                }),
            ),
            audioId: hls.audioTrack >= 0 && hls.audioTracks.length > 0 ? String(hls.audioTrack) : null,
            subtitles: hls.subtitleTracks.map((track, i) => makeTrack(String(i), i, { name: track.name, language: track.lang })),
            subtitleId: hls.subtitleTrack >= 0 ? String(hls.subtitleTrack) : null,
        }),
        setAudio: (id) => {
            const index = Number(id);
            if (index >= 0 && index < hls.audioTracks.length) hls.audioTrack = index;
        },
        setSubtitle: (id) => {
            const index = id === null ? -1 : Number(id);
            hls.subtitleDisplay = index >= 0;
            if (index < hls.subtitleTracks.length) hls.subtitleTrack = index;
        },
    };
}

type CustomLoader = NonNullable<NonNullable<Parameters<typeof mpegts.createPlayer>[1]>['customLoader']>;

// DOMException's legacy code for NotSupportedError
const NOT_SUPPORTED_ERROR_CODE = 9;

/**
 * MPEG-TS through mpegts.js. When the browser turns a track's codec down (AC-3 audio, usually),
 * it starts again through the loader that converts the audio to AAC (`mediabunny/live-audio-loader.ts`).
 */
function attachMpegTs(video: HTMLVideoElement, url: string, live: boolean, callbacks: Callbacks, hub: TrackHub): Player {
    if (!mpegts.getFeatureList().mseLivePlayback) {
        return attachNative(video, url, callbacks, hub);
    }
    let current: Player = { destroy: () => {} };
    let destroyed = false;
    const start = (customLoader?: CustomLoader) => {
        current = startMpegTs(video, url, live, callbacks, customLoader, () => {
            // mpegts.js is still inside the error event it reported this from
            setTimeout(() => {
                if (destroyed) return;
                current.destroy();
                void import('./mediabunny/live-audio-loader').then(
                    ({ LiveAudioLoader }) => {
                        if (!destroyed) start(LiveAudioLoader as unknown as CustomLoader);
                    },
                    (error: unknown) => callbacks.onError(playbackError('failed', errorMessage(error))),
                );
            });
        });
    };
    start();
    return {
        destroy: () => {
            destroyed = true;
            current.destroy();
        },
    };
}

function startMpegTs(
    video: HTMLVideoElement,
    url: string,
    live: boolean,
    callbacks: Callbacks,
    customLoader: CustomLoader | undefined,
    convertAudio: () => void,
): Player {
    callbacks.onDetails({ engine: 'mpegts', audioConverted: !!customLoader });
    const player = mpegts.createPlayer(
        { type: 'mpegts', url, isLive: live, cors: true },
        {
            // The converting loader runs on the page, so the demuxer does too
            enableWorker: !customLoader,
            lazyLoad: customLoader ? false : undefined,
            customLoader,
            enableStashBuffer: live,
            // Latency chasing seeks while mpegts.js still has SourceBuffer work queued, which
            // throws; a floating player doesn't need sub-second latency
            liveBufferLatencyChasing: false,
            liveSync: false,
            autoCleanupSourceBuffer: true,
            autoCleanupMaxBackwardDuration: live ? 30 : 60,
            autoCleanupMinBackwardDuration: live ? 15 : 30,
            reuseRedirectedURL: true,
        },
    );
    player.attachMediaElement(video);
    player.load();
    player.on(mpegts.Events.MEDIA_INFO, (info: Record<string, unknown>) => {
        callbacks.onDetails({
            resolution: info.width && info.height ? `${info.width}x${info.height}` : undefined,
            videoCodec: typeof info.videoCodec === 'string' ? info.videoCodec : undefined,
            audioCodec: typeof info.audioCodec === 'string' ? info.audioCodec : undefined,
            audioChannels:
                typeof info.audioChannelCount === 'number' ? (info.audioChannelCount === 2 ? '2.0' : String(info.audioChannelCount)) : undefined,
            framerate: typeof info.fps === 'number' ? info.fps : undefined,
        });
        callbacks.onReady();
    });
    player.on(mpegts.Events.ERROR, (type: string, details: string, info?: { code?: number }) => {
        // The browser turned a track's codec down. That doesn't say which (Firefox leaves it
        // out), but AC-3 audio is the usual reason
        if (details === 'MediaMSEError' && info?.code === NOT_SUPPORTED_ERROR_CODE) {
            if (!customLoader) {
                convertAudio();
                return;
            }
            callbacks.onError(playbackError('unsupported_format'));
            return;
        }
        callbacks.onError(playbackError('mpegts', `${type}: ${details}`));
    });
    return {
        destroy: () => {
            try {
                player.destroy();
            } catch {
                // Already torn down
            }
            video.removeAttribute('src');
        },
    };
}

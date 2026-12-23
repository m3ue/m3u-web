/** Which of the engine's players a stream plays through. */
export type StreamKind = 'hls' | 'mpegts' | 'mkv' | 'native';

/** The player that ended up playing the stream, for a details panel. */
export type Engine = 'hls' | 'hls-native' | 'mpegts' | 'mkv' | 'native';

/** What the engine learned about the stream. Codec names are display names (`H.264`, `E-AC-3`). */
export type StreamDetails = {
    engine: Engine;
    /** The audio is converted to AAC in the browser (an MKV's or a live stream's AC-3, DTS or TrueHD). */
    audioConverted?: boolean;
    resolution?: string;
    videoCodec?: string;
    audioCodec?: string;
    audioChannels?: string;
    bitrate?: number;
    framerate?: number;
};

/**
 * Why a stream can't play. Apps word these themselves (and translate them); `message` is an
 * English fallback and `detail` the codec or library message the code is about.
 *
 * - `unsupported_video`, `unsupported_audio`: the browser can't play the codec (`detail` names it).
 * - `unsupported_format`: the browser turned the stream's format down, even with its audio converted.
 * - `no_video`: the MKV has no video track.
 * - `unreadable`: the server sent no media (a broken provider link, an error page).
 * - `hls_unsupported`: no MSE and no native HLS.
 * - `hls`: hls.js failed and couldn't recover (`detail` is its error, `manifestLoadError`).
 * - `mpegts`: mpegts.js failed (`detail` is its error type and detail, `NetworkError: HttpStatusCodeInvalid`).
 * - `failed`: anything else (`detail` is the error's message).
 */
export type PlaybackErrorCode =
    'unsupported_video' | 'unsupported_audio' | 'unsupported_format' | 'no_video' | 'unreadable' | 'hls_unsupported' | 'hls' | 'mpegts' | 'failed';

export type PlaybackError = {
    code: PlaybackErrorCode;
    message: string;
    detail?: string;
};

export type AttachOptions = {
    url: string;
    /** Live, or a recording or title with a duration. */
    live: boolean;
    /**
     * The format the server gave (`hls`, `m3u8`, `ts`, `mpegts`, `mkv`): authoritative when set.
     * Without one, the URL's extension decides (see `probeStreamKind` to ask the server instead).
     */
    format?: string;
    /** Where a recording or title starts, in seconds. */
    startSeconds?: number;
    /** Plays an MKV's video alone (diagnostics: checks the copy and seek path on a file whose audio can't play). */
    mkvAudio?: boolean;
};

export type Callbacks = {
    /** The stream is attached and has media (the host may call `video.play()` now). */
    onReady: () => void;
    onError: (error: PlaybackError) => void;
    /** Called as more is learned; merge each into what came before. */
    onDetails: (details: Partial<StreamDetails>) => void;
};

/** A stream attached to a video element; `destroy()` lets it go. */
export type Attached = { destroy: () => void };

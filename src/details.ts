import type { PlaybackError, PlaybackErrorCode, StreamDetails } from './types';

const CODEC_NAMES: Record<string, string> = {
    avc: 'H.264',
    avc1: 'H.264',
    hvc1: 'HEVC',
    hev1: 'HEVC',
    mp4a: 'AAC',
    'ac-3': 'AC-3',
    'ec-3': 'E-AC-3',
    hevc: 'HEVC',
    vp8: 'VP8',
    vp9: 'VP9',
    av1: 'AV1',
    aac: 'AAC',
    opus: 'Opus',
    flac: 'FLAC',
    mp3: 'MP3',
    vorbis: 'Vorbis',
    ac3: 'AC-3',
    eac3: 'E-AC-3',
    dts: 'DTS',
    truehd: 'TrueHD',
};

/** A codec's display name (`eac3` is `E-AC-3`); a list (`ac3, dts`) names each. */
export function codecName(codec: string | null | undefined): string | undefined {
    if (!codec) return undefined;
    return codec
        .split(', ')
        .map((one) => CODEC_NAMES[one] ?? one.toUpperCase())
        .join(', ');
}

const ENGINE_LABELS: Record<StreamDetails['engine'], string> = {
    hls: 'HLS',
    'hls-native': 'HLS (Native)',
    mpegts: 'MPEG-TS',
    mkv: 'MKV (Mediabunny)',
    native: 'Native',
};

/** An English label for the engine (`MPEG-TS (AC-3 to AAC)`). */
export function engineLabel(details: Pick<StreamDetails, 'engine' | 'audioConverted' | 'audioCodec'>): string {
    const label = ENGINE_LABELS[details.engine];
    if (!details.audioConverted) return label;
    if (details.engine === 'mpegts') return `${label} (AC-3 to AAC)`;
    return details.audioCodec ? `${label} (${details.audioCodec} to AAC)` : label;
}

const MESSAGES: Record<PlaybackErrorCode, (detail: string) => string> = {
    unsupported_video: (detail) => `This video's format (${detail}) can't play in this browser.`,
    unsupported_audio: (detail) => `This video's audio (${detail}) can't play in this browser.`,
    unsupported_format: () => "This browser can't play this channel's format.",
    no_video: () => 'This MKV file has no video track.',
    unreadable: () => "The server didn't return a playable video file. The provider may be down, or this title's link may be broken.",
    hls_unsupported: () => 'HLS is not supported in this browser',
    hls: (detail) => `HLS: ${detail || 'Unknown error'}`,
    mpegts: (detail) => `MPEG-TS: ${detail || 'Unknown error'}`,
    failed: (detail) => detail || 'Playback failed',
};

export function playbackError(code: PlaybackErrorCode, detail?: string): PlaybackError {
    const shown = code === 'unsupported_video' || code === 'unsupported_audio' ? (codecName(detail) ?? 'unknown') : (detail ?? '');
    return { code, message: MESSAGES[code](shown), detail: code === 'unsupported_video' || code === 'unsupported_audio' ? shown : detail };
}

export function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

import { describe, expect, test } from 'vitest';

import { codecName, engineLabel, playbackError } from '../src/details';

describe('codecName', () => {
    test('names known codecs and upper-cases the rest', () => {
        expect(codecName('eac3')).toBe('E-AC-3');
        expect(codecName('avc')).toBe('H.264');
        expect(codecName('mp4a')).toBe('AAC');
        expect(codecName('pcm-s16')).toBe('PCM-S16');
        expect(codecName(null)).toBeUndefined();
    });

    test('names each codec of a list', () => {
        expect(codecName('ac3, dts')).toBe('AC-3, DTS');
    });
});

describe('engineLabel', () => {
    test('says when the audio is converted', () => {
        expect(engineLabel({ engine: 'mpegts' })).toBe('MPEG-TS');
        expect(engineLabel({ engine: 'mpegts', audioConverted: true })).toBe('MPEG-TS (AC-3 to AAC)');
        expect(engineLabel({ engine: 'mkv', audioConverted: true, audioCodec: 'TrueHD' })).toBe('MKV (Mediabunny) (TrueHD to AAC)');
    });
});

describe('playbackError', () => {
    test('names the codec it is about', () => {
        expect(playbackError('unsupported_audio', 'truehd')).toEqual({
            code: 'unsupported_audio',
            message: "This video's audio (TrueHD) can't play in this browser.",
            detail: 'TrueHD',
        });
    });

    test('keeps the library message as the detail', () => {
        expect(playbackError('mpegts', 'NetworkError')).toEqual({ code: 'mpegts', message: 'MPEG-TS: NetworkError', detail: 'NetworkError' });
        expect(playbackError('hls', 'manifestLoadError')).toEqual({ code: 'hls', message: 'HLS: manifestLoadError', detail: 'manifestLoadError' });
    });
});

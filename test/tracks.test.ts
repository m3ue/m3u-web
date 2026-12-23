import { describe, expect, test } from 'vitest';

import { languageName, makeTrack, srtToVtt } from '../src/tracks';

describe('languageName', () => {
    test('names two- and three-letter codes', () => {
        expect(languageName('en')).toBe('English');
        expect(languageName('eng')).toBe('English');
        expect(languageName('ger')).toBe('German');
        expect(languageName('pt-BR')).toBe('Brazilian Portuguese');
    });

    test('has no name for undetermined or unknown codes', () => {
        expect(languageName('und')).toBeUndefined();
        expect(languageName('qqq')).toBeUndefined();
        expect(languageName('not a code')).toBeUndefined();
        expect(languageName(undefined)).toBeUndefined();
    });
});

describe('makeTrack', () => {
    test('labels an audio track by language, codec and channels', () => {
        expect(makeTrack('2', 1, { language: 'eng', codec: 'ac3', channels: 6 })).toEqual({
            id: '2',
            label: 'English (AC-3, 5.1)',
            language: 'eng',
            codec: 'AC-3',
            channels: 6,
        });
    });

    test("prefers the track's name, then falls back to its position", () => {
        expect(makeTrack('a', 0, { name: 'Commentary', language: 'eng', channels: 2 }).label).toBe('Commentary (Stereo)');
        expect(makeTrack('b', 2, { language: 'und' })).toEqual({ id: 'b', label: 'Track 3' });
        expect(makeTrack('c', 0, { name: 'SoundHandler', language: 'ger' }).label).toBe('German');
    });
});

describe('srtToVtt', () => {
    test('adds the header and moves milliseconds behind a dot', () => {
        const srt = '\uFEFF1\r\n00:00:01,000 --> 00:00:02,500\r\nHello, world\r\n\r\n2\r\n00:01:00,000 --> 00:01:01,000\r\nAgain\r\n';
        expect(srtToVtt(srt)).toBe('WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.500\nHello, world\n\n2\n00:01:00.000 --> 00:01:01.000\nAgain\n');
    });

    test('passes WebVTT through', () => {
        const vtt = 'WEBVTT\n\n00:01.000 --> 00:02.000\nHi\n';
        expect(srtToVtt(vtt)).toBe(vtt);
    });
});

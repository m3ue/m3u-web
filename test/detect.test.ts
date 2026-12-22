import { describe, expect, test } from 'vitest';

import { streamKindForFormat, streamKindForResponse } from '../src/detect';

// M3U TV's web_stream_kind_test.dart
function kind(
    contentType: string,
    { requested = '/live/u/p/5.m3u8', resolved, live = true }: { requested?: string; resolved?: string; live?: boolean } = {},
) {
    return streamKindForResponse({
        contentType,
        requestedUrl: `http://editor.test${requested}?proxy=true`,
        resolvedUrl: resolved ? `http://editor.test${resolved}?username=u` : null,
        live,
    });
}

describe('streamKindForResponse', () => {
    test('live .m3u8 request redirected to raw MPEG-TS uses mpegts', () => {
        expect(kind('video/mp2t', { resolved: '/m3u-proxy/stream/abc' })).toBe('mpegts');
    });

    test('live proxy stream with no known type uses mpegts', () => {
        expect(kind('application/octet-stream', { resolved: '/m3u-proxy/stream/abc' })).toBe('mpegts');
    });

    test('HLS output uses hls', () => {
        expect(kind('application/vnd.apple.mpegurl', { resolved: '/m3u-proxy/hls/abc/playlist.m3u8' })).toBe('hls');
        expect(kind('text/plain', { resolved: '/m3u-proxy/hls/abc/playlist.m3u8' })).toBe('hls');
    });

    test('a failed probe falls back to the requested extension', () => {
        expect(kind('')).toBe('hls');
        expect(kind('', { requested: '/timeshift/u/p/60/x/5.ts', live: false })).toBe('mpegts');
    });

    test('VOD containers keep their players', () => {
        expect(kind('application/octet-stream', { requested: '/movie/u/p/5.mkv', resolved: '/m3u-proxy/stream/abc', live: false })).toBe('mkv');
        expect(kind('video/mp4', { requested: '/movie/u/p/5.mp4', resolved: '/m3u-proxy/stream/abc', live: false })).toBe('native');
    });

    test('a live MKV plays natively', () => {
        expect(kind('video/x-matroska', { requested: '/live/u/p/5.mkv' })).toBe('native');
    });
});

// M3U Editor's engine.ts
describe('streamKindForFormat', () => {
    test('the server format is authoritative', () => {
        expect(streamKindForFormat('/live/1.ts', 'hls', true)).toBe('hls');
        expect(streamKindForFormat('/live/1.m3u8', 'ts', true)).toBe('mpegts');
        expect(streamKindForFormat('/movie/1', 'mpegts', false)).toBe('mpegts');
        expect(streamKindForFormat('/movie/1', 'mkv', false)).toBe('mkv');
        expect(streamKindForFormat('/movie/1.mkv', 'mp4', false)).toBe('native');
    });

    test('without a format the URL decides', () => {
        expect(streamKindForFormat('/live/1.m3u8?token=a', '', true)).toBe('hls');
        expect(streamKindForFormat('/movie/1.MKV?token=a', '', false)).toBe('mkv');
        expect(streamKindForFormat('/movie/1.mp4', '', false)).toBe('native');
    });

    test('a live MKV plays natively', () => {
        expect(streamKindForFormat('/live/1.mkv', 'mkv', true)).toBe('native');
    });
});

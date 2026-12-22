import type { StreamKind } from './types';

/**
 * The player for a stream from the format the server gave, else the URL's extension. A live MKV
 * plays natively: the MKV player needs a file with a duration and an index to seek with.
 */
export function streamKindForFormat(url: string, format: string | undefined, live: boolean): StreamKind {
    const effective = format || (url.includes('.m3u8') ? 'm3u8' : '');
    if (effective === 'hls' || effective === 'm3u8') return 'hls';
    if (effective === 'ts' || effective === 'mpegts') return 'mpegts';
    if (!live && (effective === 'mkv' || (!format && /\.mkv(?:\?|$)/i.test(url)))) return 'mkv';
    return 'native';
}

/**
 * The player for a stream from a probe of it (M3U TV's `webStreamKind`).
 *
 * What the server sends wins over the requested extension: live channels are always requested as
 * `.m3u8`, but the editor redirects to raw MPEG-TS when nothing converts the stream to HLS, and
 * hls.js waits on that endless body forever without reporting an error. `resolvedUrl` is where the
 * probe ended up after redirects, or null when it failed. URLs are only consulted when
 * `contentType` doesn't name a format.
 */
export function streamKindForResponse({
    contentType,
    requestedUrl,
    resolvedUrl,
    live,
}: {
    contentType: string;
    requestedUrl: string;
    resolvedUrl: string | null;
    live: boolean;
}): StreamKind {
    const type = contentType.toLowerCase();
    if (type.includes('mpegurl')) return 'hls';
    if (type.includes('mp2t')) return 'mpegts';
    if (type.includes('matroska')) return live ? 'native' : 'mkv';

    const path = pathOf(resolvedUrl ?? requestedUrl);
    if (path.endsWith('.m3u8')) return 'hls';
    if (type.startsWith('video/')) return 'native';
    if (path.endsWith('.ts')) return 'mpegts';

    const isProxyStream = path.includes('/stream/');
    if (live && isProxyStream) return 'mpegts';

    // The proxy's `/stream/<id>` has no extension, so use the requested one
    const requestedPath = pathOf(requestedUrl);
    if (requestedPath.endsWith('.ts')) return 'mpegts';
    if (requestedPath.endsWith('.mkv') || path.endsWith('.mkv')) return live ? 'native' : 'mkv';
    if (requestedPath.endsWith('.m3u8') && !isProxyStream) return 'hls';
    return 'native';
}

/**
 * Asks the server which player a stream needs: reads only the response headers of a GET, then
 * cancels the body, so a live stream's endless body is never buffered just to learn its format.
 * A failed request falls back to the URL's extension; the chosen player reports its own error if
 * the URL doesn't work at all.
 */
export async function probeStreamKind(url: string, live: boolean, init?: RequestInit): Promise<StreamKind> {
    const requestedUrl = absolute(url);
    let contentType = '';
    let resolvedUrl: string | null = null;
    const controller = new AbortController();
    init?.signal?.addEventListener('abort', () => controller.abort(), { once: true });
    try {
        const response = await fetch(requestedUrl, { credentials: 'same-origin', ...init, signal: controller.signal });
        contentType = response.headers.get('content-type') ?? '';
        resolvedUrl = response.url || null;
        void response.body?.cancel().catch(() => {});
    } catch {
        // Falls back to the requested URL
    } finally {
        controller.abort();
    }
    return streamKindForResponse({ contentType, requestedUrl, resolvedUrl, live });
}

/**
 * A URL resolved against the page. Servers hand out site-relative URLs (`/live/...`), which a
 * worker (mpegts.js's demuxer) can't resolve, having no page to resolve them against.
 */
export function absolute(url: string): string {
    return typeof window === 'undefined' ? url : new URL(url, window.location.href).href;
}

function pathOf(url: string): string {
    try {
        return new URL(url, 'http://localhost').pathname.toLowerCase();
    } catch {
        return url.toLowerCase();
    }
}

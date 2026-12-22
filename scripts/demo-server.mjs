// Serves the repo for the demo page (`npm run demo`), with the Range requests the MKV player reads
// through. Not Vite's dev server: that treats every `.ts` URL (an MPEG-TS stream, an HLS segment)
// as TypeScript to compile.
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
const port = Number(process.env.PORT ?? 5199);
const types = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.map': 'application/json',
    '.m3u8': 'application/vnd.apple.mpegurl',
    '.ts': 'video/mp2t',
    '.mp4': 'video/mp4',
    '.mkv': 'video/x-matroska',
};

createServer((request, response) => {
    let path = normalize(decodeURIComponent(new URL(request.url, 'http://localhost').pathname));
    if (path.endsWith('/')) path += 'index.html';
    const file = join(root, path);
    let stat;
    try {
        stat = file.startsWith(root) ? statSync(file) : null;
    } catch {
        stat = null;
    }
    if (!stat?.isFile()) {
        response.writeHead(404).end('Not found');
        return;
    }
    const headers = { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? '');
    if (range) {
        const start = range[1] ? Number(range[1]) : Math.max(0, stat.size - Number(range[2]));
        const end = range[1] && range[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1;
        if (start > end || start >= stat.size) {
            response.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }).end();
            return;
        }
        response.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1 });
        createReadStream(file, { start, end }).pipe(response);
        return;
    }
    response.writeHead(200, { ...headers, 'Content-Length': stat.size });
    if (request.method === 'HEAD') response.end();
    else createReadStream(file).pipe(response);
}).listen(port, () => console.log(`Demo at http://localhost:${port}/demo/`));

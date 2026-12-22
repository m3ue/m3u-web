// Copies the licenses of the libraries bundled into dist/ (dist/licenses/<package>/), which the
// apps that serve the files ship with them. The @mediabunny/* coders are FFmpeg builds, under the
// LGPL files every one of them ships alike (dist/licenses/ffmpeg/).
import { cpSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const bundled = ['hls.js', 'mpegts.js', 'mediabunny', '@mediabunny/ac3', '@mediabunny/dts', '@mediabunny/truehd', '@mediabunny/aac-encoder'];
const out = 'dist/licenses';

for (const name of bundled) {
    const root = join('node_modules', name);
    const files = readdirSync(root).filter((file) => /^(licen[cs]e|copying|notice)/i.test(file) && statSync(join(root, file)).isFile());
    if (files.length === 0) throw new Error(`${name} ships no license file`);
    mkdirSync(join(out, name), { recursive: true });
    for (const file of files) cpSync(join(root, file), join(out, name, file));
}

const ffmpeg = 'node_modules/@mediabunny/ac3/licenses/ffmpeg';
if (!existsSync(ffmpeg)) throw new Error(`${ffmpeg} is missing`);
cpSync(ffmpeg, join(out, 'ffmpeg'), { recursive: true });

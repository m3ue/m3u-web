import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

import pkg from './package.json' with { type: 'json' };

// The live AC-3 conversion drives the coders the @mediabunny/* extensions register, so they
// register through a shim that records them (it imports the real Mediabunny itself). Applied here,
// in the package's own build, so the apps that use the package need no resolver of their own.
const coders = fileURLToPath(new URL('./src/mediabunny/coders.ts', import.meta.url));
const mediabunnyCoderShim = {
    name: 'm3u-web-mediabunny-coders',
    enforce: 'pre' as const,
    resolveId(source: string, importer: string | undefined) {
        return source === 'mediabunny' && importer?.includes('/node_modules/@mediabunny/') ? coders : null;
    },
};

export default defineConfig({
    plugins: [mediabunnyCoderShim],
    define: { __M3U_WEB_VERSION__: JSON.stringify(pkg.version) },
    build: {
        target: 'es2022',
        sourcemap: true,
        // Everything the engine plays with is bundled in, so the apps pin one version of it: this
        // package's. MKV playback and the audio conversion stay separate chunks, loaded on first use.
        lib: {
            entry: { index: 'src/index.ts', standalone: 'src/standalone.ts' },
            formats: ['es'],
        },
        rolldownOptions: {
            output: { chunkFileNames: 'chunks/[name]-[hash].js', minify: true },
        },
    },
    test: {
        include: ['test/**/*.test.ts'],
    },
});

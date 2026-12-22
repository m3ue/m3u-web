/**
 * Mediabunny's FFmpeg-based WebAssembly coders, each loaded the first time a stream needs it and
 * registered once per page. They don't use WebCodecs, so they work on plain-HTTP installs too
 * (WebCodecs needs a secure context). FFmpeg decodes TrueHD's and DTS-HD's core channels, so
 * Atmos and DTS:X object data isn't kept.
 */
const DECODERS: Record<string, () => Promise<unknown>> = {
    ac3: () => import('@mediabunny/ac3').then((extension) => extension.registerAc3Decoder()),
    dts: () => import('@mediabunny/dts').then((extension) => extension.registerDtsDecoder()),
    truehd: () => import('@mediabunny/truehd').then((extension) => extension.registerTrueHdDecoder()),
};

const loads = new Map<string, Promise<unknown>>();

function load(name: string, start: () => Promise<unknown>) {
    let loading = loads.get(name);
    if (!loading) {
        loading = start().catch((error: unknown) => {
            loads.delete(name);
            throw error;
        });
        loads.set(name, loading);
    }
    return loading;
}

/** The audio codecs the engine converts to AAC. */
export function canConvertAudio(codec: string | null | undefined): boolean {
    return !!codec && Object.hasOwn(DECODERS, decoderFor(codec));
}

/** Loads the codec's decoder and the AAC encoder. */
export function loadAudioConversion(codec: string) {
    const decoder = decoderFor(codec);
    return Promise.all([
        load(decoder, DECODERS[decoder]),
        load('aac-encoder', () => import('@mediabunny/aac-encoder').then((extension) => extension.registerAacEncoder())),
    ]);
}

function decoderFor(codec: string) {
    return codec === 'eac3' ? 'ac3' : codec;
}

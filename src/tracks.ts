import { codecName, errorMessage } from './details';
import type { ExternalSubtitle, Track, Tracks } from './types';

/** An engine's own tracks: the hub adds the external subtitles. */
export type TrackControl = {
    get: () => Tracks;
    setAudio: (id: string) => void;
    /** Null turns the engine's own subtitles off. */
    setSubtitle: (id: string | null) => void;
};

const NO_TRACKS: Tracks = { audio: [], subtitles: [], audioId: null, subtitleId: null };

const EXTERNAL_PREFIX = 'ext:';

let languageNames: Intl.DisplayNames | null | undefined;

/** A language code's English name (`eng` and `en` are `English`), or undefined when it has none. */
export function languageName(code: string | null | undefined): string | undefined {
    if (!code || code === 'und' || code === 'zxx' || code === 'mul') return undefined;
    if (languageNames === undefined) {
        try {
            languageNames = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });
        } catch {
            languageNames = null;
        }
    }
    try {
        return languageNames?.of(code) ?? undefined;
    } catch {
        return undefined;
    }
}

// Names muxers write into every track (an MP4's handler name), which say nothing to a viewer
const GENERIC_NAMES = /^(sound|video|subtitle|text)handler$|^core media (audio|video|text)$|^(stereo|mono|surround)$/i;

const CHANNEL_LAYOUTS: Record<number, string> = { 1: 'Mono', 2: 'Stereo', 6: '5.1', 8: '7.1' };

/**
 * A track for the picker: its name, else its language, else `Track N`, with an audio track's codec
 * and channels after it (`English (AC-3, 5.1)`).
 */
export function makeTrack(
    id: string,
    index: number,
    info: { name?: string | null; language?: string | null; codec?: string | null; channels?: number | null },
): Track {
    const language = info.language && info.language !== 'und' ? info.language : undefined;
    const codec = codecName(info.codec ?? undefined);
    const channels = info.channels && info.channels > 0 ? info.channels : undefined;
    const given = info.name?.trim();
    const name = (given && !GENERIC_NAMES.test(given) ? given : undefined) || languageName(language) || `Track ${index + 1}`;
    const extras = [codec, channels ? (CHANNEL_LAYOUTS[channels] ?? `${channels} channels`) : undefined].filter(Boolean);
    return {
        id,
        label: extras.length > 0 ? `${name} (${extras.join(', ')})` : name,
        ...(language ? { language } : {}),
        ...(codec ? { codec } : {}),
        ...(channels ? { channels } : {}),
    };
}

/** SRT to WebVTT: a header, and `.` before the milliseconds. A WebVTT file passes through. */
export function srtToVtt(text: string): string {
    const body = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    if (/^WEBVTT/.test(body)) return body;
    const cues = body.replace(/^(\d+:\d{2}:\d{2}),(\d{3}) --> (\d+:\d{2}:\d{2}),(\d{3})/gm, '$1.$2 --> $3.$4');
    return `WEBVTT\n\n${cues}`;
}

type External = {
    track: Track;
    source: ExternalSubtitle;
    element: HTMLTrackElement | null;
    loading: Promise<HTMLTrackElement | null> | null;
};

/**
 * The tracks one attached stream offers: the engine's (which may change engine, as HLS falls back
 * to native) and the host's subtitle files, loaded when first picked and shown as the video's own
 * text track. Calls `onTracks` whenever the set or the picked ones change.
 */
export class TrackHub {
    private engine: TrackControl | null = null;
    private readonly externals: External[];
    private externalId: string | null = null;
    private last = '';
    private destroyed = false;
    /** Text tracks of this hub's own `<track>` elements, which the native engine leaves out. */
    readonly owned = new Set<TextTrack>();

    constructor(
        private readonly video: HTMLVideoElement,
        subtitles: ExternalSubtitle[],
        private readonly onTracks: ((tracks: Tracks) => void) | undefined,
    ) {
        this.externals = subtitles.map((source, index) => ({
            track: makeTrack(`${EXTERNAL_PREFIX}${index}`, index, { name: source.label, language: source.language }),
            source,
            element: null,
            loading: null,
        }));
    }

    setEngine(engine: TrackControl | null) {
        this.engine = engine;
        this.changed();
    }

    readonly changed = () => {
        if (this.destroyed || !this.onTracks) return;
        const tracks = this.tracks();
        const key = JSON.stringify(tracks);
        if (key === this.last) return;
        this.last = key;
        try {
            this.onTracks(tracks);
        } catch {
            // The host's callback must never break playback
        }
    };

    tracks(): Tracks {
        const own = this.engine?.get() ?? NO_TRACKS;
        return {
            audio: own.audio,
            subtitles: [...own.subtitles, ...this.externals.map((external) => external.track)],
            audioId: own.audioId,
            subtitleId: this.externalId ?? own.subtitleId,
        };
    }

    setAudioTrack(id: string) {
        if (this.destroyed) return;
        this.engine?.setAudio(id);
        this.changed();
    }

    setSubtitleTrack(id: string | null) {
        if (this.destroyed) return;
        const external = id?.startsWith(EXTERNAL_PREFIX) ? this.externals.find((one) => one.track.id === id) : undefined;
        if (id !== null && !external && !this.engine?.get().subtitles.some((track) => track.id === id)) return;
        this.showExternal(external ?? null);
        this.engine?.setSubtitle(external ? null : id);
        this.changed();
    }

    private showExternal(external: External | null) {
        this.externalId = external?.track.id ?? null;
        for (const other of this.externals) {
            if (other !== external && other.element) other.element.track.mode = 'disabled';
        }
        if (!external) return;
        external.loading ??= this.load(external);
        void external.loading.then((element) => {
            if (element && this.externalId === external.track.id && !this.destroyed) element.track.mode = 'showing';
        });
    }

    private async load(external: External): Promise<HTMLTrackElement | null> {
        try {
            const response = await fetch(external.source.url, { credentials: 'same-origin' });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const vtt = srtToVtt(await response.text());
            if (this.destroyed) return null;
            const element = document.createElement('track');
            element.kind = 'subtitles';
            element.label = external.track.label;
            if (external.track.language) element.srclang = external.track.language;
            element.src = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
            this.owned.add(element.track);
            this.video.appendChild(element);
            external.element = element;
            return element;
        } catch (error) {
            // Subtitles that won't load turn off rather than stop playback; picking them again retries
            external.loading = null;
            console.warn(`M3U Web: couldn't load the subtitles at ${external.source.url}: ${errorMessage(error)}`);
            if (this.externalId === external.track.id && !this.destroyed) {
                this.externalId = null;
                this.changed();
            }
            return null;
        }
    }

    destroy() {
        this.destroyed = true;
        for (const external of this.externals) {
            if (!external.element) continue;
            external.element.track.mode = 'disabled';
            URL.revokeObjectURL(external.element.src);
            external.element.remove();
        }
    }
}

type AudioTrackLike = { id: string; label: string; language: string; enabled: boolean };
type AudioTrackListLike = EventTarget & { readonly length: number; [index: number]: AudioTrackLike };

/**
 * The video element's own tracks: its audio tracks (Safari; most other browsers don't list them)
 * and its subtitle and caption text tracks, leaving out the hub's.
 */
export function nativeTracks(video: HTMLVideoElement, hub: TrackHub): { control: TrackControl; destroy: () => void } {
    const audioList = (video as HTMLVideoElement & { audioTracks?: AudioTrackListLike }).audioTracks;
    const textList = video.textTracks;
    const texts = () => {
        const found: { track: TextTrack; index: number }[] = [];
        for (let i = 0; i < textList.length; i++) {
            const track = textList[i];
            if ((track.kind === 'subtitles' || track.kind === 'captions') && !hub.owned.has(track)) found.push({ track, index: i });
        }
        return found;
    };
    const control: TrackControl = {
        get: () => {
            const audio: Track[] = [];
            let audioId: string | null = null;
            for (let i = 0; audioList && i < audioList.length; i++) {
                const track = audioList[i];
                audio.push(makeTrack(String(i), i, { name: track.label, language: track.language }));
                if (track.enabled && audioId === null) audioId = String(i);
            }
            const subtitles = texts();
            const showing = subtitles.find(({ track }) => track.mode === 'showing');
            return {
                audio,
                audioId,
                subtitles: subtitles.map(({ track, index }, i) => makeTrack(`text:${index}`, i, { name: track.label, language: track.language })),
                subtitleId: showing ? `text:${showing.index}` : null,
            };
        },
        setAudio: (id) => {
            if (!audioList || !audioList[Number(id)]) return;
            const picked = Number(id);
            // Enable first, so the element never has every track off at once
            audioList[picked].enabled = true;
            for (let i = 0; i < audioList.length; i++) {
                if (i !== picked) audioList[i].enabled = false;
            }
        },
        setSubtitle: (id) => {
            for (const { track, index } of texts()) {
                track.mode = `text:${index}` === id ? 'showing' : 'disabled';
            }
        },
    };
    const events = ['addtrack', 'removetrack', 'change'];
    for (const event of events) {
        audioList?.addEventListener(event, hub.changed);
        textList.addEventListener(event, hub.changed);
    }
    return {
        control,
        destroy: () => {
            for (const event of events) {
                audioList?.removeEventListener(event, hub.changed);
                textList.removeEventListener(event, hub.changed);
            }
        },
    };
}

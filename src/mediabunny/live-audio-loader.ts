/**
 * mpegts.js's `customLoader` for live MPEG-TS whose AC-3 audio the browser rejects: it fetches the
 * stream itself and hands mpegts.js the stream `TsAudioFilter` rewrote, with the audio as AAC. The
 * loader needs mpegts.js's `enableWorker: false`.
 */
import mpegts from 'mpegts.js';

import { TsAudioFilter } from './ts-audio-filter';

type LoaderError = (typeof mpegts.LoaderErrors)[keyof typeof mpegts.LoaderErrors];

/** mpegts.js's `customLoader` that converts the stream's AC-3 audio to AAC on its way in. */
export class LiveAudioLoader extends mpegts.BaseLoader {
    private abortController: AbortController | null = null;

    constructor() {
        super('m3u-live-audio');
        this._needStash = true;
    }

    open(dataSource: { url: string }) {
        this._status = mpegts.LoaderStatus.kConnecting;
        const controller = new AbortController();
        this.abortController = controller;
        void this.run(dataSource.url, controller);
    }

    abort() {
        this.abortController?.abort();
        this._status = mpegts.LoaderStatus.kComplete;
    }

    destroy() {
        this.abortController?.abort();
        super.destroy();
    }

    private async run(url: string, controller: AbortController) {
        const signal = controller.signal;
        const filter = new TsAudioFilter();
        try {
            const response = await fetch(url, { signal, credentials: 'same-origin', cache: 'no-store' });
            if (!response.ok || !response.body) {
                void response.body?.cancel();
                this.fail(mpegts.LoaderErrors.HTTP_STATUS_CODE_INVALID, { code: response.status, msg: response.statusText });
                return;
            }
            this._status = mpegts.LoaderStatus.kBuffering;
            const reader = response.body.getReader();
            let position = 0;
            while (true) {
                const { done, value } = await reader.read();
                if (signal.aborted) return;
                if (done) break;
                const data = await filter.push(value);
                if (signal.aborted) return;
                if (data.length === 0) continue;
                const start = position;
                position += data.length;
                this.onDataArrival?.(data.buffer, start, position);
            }
            this._status = mpegts.LoaderStatus.kComplete;
            this.onComplete?.(0, position - 1);
        } catch (error) {
            if (signal.aborted) return;
            this.fail(mpegts.LoaderErrors.EXCEPTION, { code: -1, msg: error instanceof Error ? error.message : String(error) });
        } finally {
            if (!signal.aborted) controller.abort();
            filter.close().catch(() => {});
        }
    }

    private fail(type: LoaderError, info: { code: number; msg: string }) {
        this._status = mpegts.LoaderStatus.kError;
        this.onError?.(type as unknown as Parameters<LiveAudioLoader['onError']>[0], info);
    }
}

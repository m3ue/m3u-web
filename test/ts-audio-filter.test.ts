import { describe, expect, test } from 'vitest';

import { type FrameHeader, crc32, parseFrameHeader, TsAudioFilter } from '../src/mediabunny/ts-audio-filter';

const PMT_PID = 0x1000;
const VIDEO_PID = 0x100;
const AC3_PID = 0x101;
const AAC_PID = 0x102;

/** A 188-byte packet carrying `payload`, padded with adaptation-field stuffing. */
function packet(pid: number, payload: Uint8Array, unitStart: boolean, counter = 0): Uint8Array {
    const out = new Uint8Array(188).fill(0xff);
    out[0] = 0x47;
    out[1] = (unitStart ? 0x40 : 0) | (pid >> 8);
    out[2] = pid & 0xff;
    const stuffing = 184 - payload.length;
    if (stuffing < 0) throw new Error('payload too large');
    out[3] = (stuffing > 0 ? 0x30 : 0x10) | counter;
    if (stuffing > 0) {
        out[4] = stuffing - 1;
        if (stuffing > 1) out[5] = 0;
    }
    out.set(payload, 188 - payload.length);
    return out;
}

/** A PSI section with its length and CRC filled in, behind a pointer field. */
function psi(body: number[]): Uint8Array {
    const length = body.length - 3 + 4;
    body[1] = 0xb0 | (length >> 8);
    body[2] = length & 0xff;
    const crc = crc32(body);
    return Uint8Array.from([0, ...body, crc >>> 24, (crc >>> 16) & 255, (crc >>> 8) & 255, crc & 255]);
}

const pat = () => psi([0x00, 0, 0, 0x00, 0x01, 0xc1, 0, 0, 0x00, 0x01, 0xe0 | (PMT_PID >> 8), PMT_PID & 0xff]);

const pmt = () =>
    psi([
        0x02,
        0,
        0,
        0x00,
        0x01,
        0xc1,
        0,
        0,
        0xe0 | (VIDEO_PID >> 8),
        VIDEO_PID & 0xff,
        0xf0,
        0,
        // H.264 video, AC-3 audio, then a second (AAC) audio track
        ...[0x1b, 0xe0 | (VIDEO_PID >> 8), VIDEO_PID & 0xff, 0xf0, 0],
        ...[0x81, 0xe0 | (AC3_PID >> 8), AC3_PID & 0xff, 0xf0, 0],
        ...[0x0f, 0xe0 | (AAC_PID >> 8), AAC_PID & 0xff, 0xf0, 0],
    ]);

/** A 48 kHz, 192 kbps AC-3 frame (768 bytes). */
function ac3Frame(): Uint8Array {
    const frame = new Uint8Array(768);
    frame.set([0x0b, 0x77, 0, 0, (0 << 6) | 20, 8 << 3]);
    return frame;
}

function pes(streamId: number, data: Uint8Array, pts: number): Uint8Array {
    return Uint8Array.from([
        0,
        0,
        1,
        streamId,
        0,
        0,
        0x80,
        0x80,
        5,
        0x21 | (Math.floor(pts / 2 ** 30) << 1),
        Math.floor(pts / 2 ** 22) & 0xff,
        (Math.floor(pts / 2 ** 14) & 0xfe) | 1,
        Math.floor(pts / 2 ** 7) & 0xff,
        ((pts % 128) << 1) | 1,
        ...data,
    ]);
}

function readPts(data: Uint8Array, at: number) {
    return ((data[at] >> 1) & 0x07) * 2 ** 30 + (data[at + 1] << 22) + ((data[at + 2] >> 1) << 15) + (data[at + 3] << 7) + (data[at + 4] >> 1);
}

/** The packets in `stream`, each with its PID and payload. */
function packets(stream: Uint8Array) {
    const found = [];
    for (let offset = 0; offset < stream.length; offset += 188) {
        const p = stream.subarray(offset, offset + 188);
        const start = p[3] & 0x20 ? 5 + p[4] : 4;
        found.push({ pid: ((p[1] & 0x1f) << 8) | p[2], unitStart: (p[1] & 0x40) !== 0, payload: p.subarray(start), raw: p });
    }
    return found;
}

/** A PES split into packets of at most 184 bytes of payload. */
function pesPackets(pid: number, data: Uint8Array): Uint8Array[] {
    const out = [];
    for (let offset = 0, counter = 0; offset < data.length; offset += 184, counter++) {
        out.push(packet(pid, data.subarray(offset, offset + 184), offset === 0, counter & 0x0f));
    }
    return out;
}

function concat(parts: Uint8Array[]) {
    const out = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
    let offset = 0;
    for (const part of parts) {
        out.set(part, offset);
        offset += part.length;
    }
    return out;
}

describe('parseFrameHeader', () => {
    test('reads an AC-3 frame', () => {
        expect(parseFrameHeader(ac3Frame(), 0)).toEqual({ codec: 'ac3', size: 768, sampleRate: 48000, primary: true });
    });

    test('reads E-AC-3 and drops its dependent substreams', () => {
        const independent = Uint8Array.from([0x0b, 0x77, 0x01, 0x7f, 0x00, 16 << 3, 0, 0]);
        expect(parseFrameHeader(independent, 0)).toEqual({ codec: 'eac3', size: 768, sampleRate: 48000, primary: true });
        const dependent = Uint8Array.from([0x0b, 0x77, 0x41, 0x7f, 0x00, 16 << 3, 0, 0]);
        expect(parseFrameHeader(dependent, 0)?.primary).toBe(false);
    });

    test('turns down anything else', () => {
        expect(parseFrameHeader(Uint8Array.from([0x47, 0x40, 0, 0, 0, 0, 0, 0]), 0)).toBeNull();
    });
});

describe('TsAudioFilter', () => {
    test('relabels the AC-3 track as AAC, drops other audio and keeps the CRC valid', async () => {
        const converted: { header: FrameHeader; pts: number | null }[] = [];
        const filter = new TsAudioFilter((onFrame) => ({
            convert: async (_frame, header, pts) => {
                converted.push({ header, pts });
                onFrame(Uint8Array.of(0xaa, 0xbb, 0xcc), pts ?? 0);
            },
            close: async () => {},
        }));
        const video = packet(VIDEO_PID, Uint8Array.of(1, 2, 3), true);
        const stream = concat([packet(0, pat(), true), packet(PMT_PID, pmt(), true), video, ...pesPackets(AC3_PID, pes(0xbd, ac3Frame(), 90_000))]);

        const out = packets(await filter.push(stream));

        // The PAT and the video pass through untouched
        expect(out.find((p) => p.pid === 0)?.raw).toEqual(packet(0, pat(), true));
        expect(out.find((p) => p.pid === VIDEO_PID)?.raw).toEqual(video);

        const pmtPayload = out.find((p) => p.pid === PMT_PID)!.payload;
        const length = 3 + (((pmtPayload[2] & 0x0f) << 8) | pmtPayload[3]);
        const section = [...pmtPayload.subarray(1, 1 + length)];
        expect(crc32(section)).toBe(0);
        const streams = [];
        for (let i = 12; i < section.length - 4; i += 5 + (((section[i + 3] & 0x0f) << 8) | section[i + 4])) {
            streams.push({ type: section[i], pid: ((section[i + 1] & 0x1f) << 8) | section[i + 2] });
        }
        expect(streams).toEqual([
            { type: 0x1b, pid: VIDEO_PID },
            { type: 0x0f, pid: AC3_PID },
        ]);

        // The AC-3 frame went to the converter with its PES timestamp, and its AAC came back as an
        // audio PES on the same PID; the AC-3 packets themselves are gone
        expect(converted).toEqual([{ header: { codec: 'ac3', size: 768, sampleRate: 48000, primary: true }, pts: 90_000 }]);
        const audio = out.filter((p) => p.pid === AC3_PID);
        expect(audio).toHaveLength(1);
        const [{ payload }] = audio;
        expect([...payload.subarray(0, 4)]).toEqual([0, 0, 1, 0xc0]);
        expect(readPts(payload, 9)).toBe(90_000);
        expect([...payload.subarray(14)]).toEqual([0xaa, 0xbb, 0xcc]);
    });

    test('passes a stream without AC-3 through', async () => {
        const filter = new TsAudioFilter((onFrame) => ({ convert: async () => onFrame(Uint8Array.of(), 0), close: async () => {} }));
        const aacOnly = psi([0x02, 0, 0, 0x00, 0x01, 0xc1, 0, 0, 0xe1, 0x00, 0xf0, 0, ...[0x0f, 0xe1, 0x02, 0xf0, 0]]);
        const aac = packet(AAC_PID, Uint8Array.of(9, 9, 9), true);
        const stream = concat([packet(0, pat(), true), packet(PMT_PID, aacOnly, true), aac]);

        const out = packets(await filter.push(stream));

        expect(out.find((p) => p.pid === AAC_PID)?.raw).toEqual(aac);
        const pmtPayload = out.find((p) => p.pid === PMT_PID)!.payload;
        expect([...pmtPayload.subarray(0, aacOnly.length)]).toEqual([...aacOnly]);
    });

    test('keeps a partial packet for the next chunk', async () => {
        const filter = new TsAudioFilter((onFrame) => ({ convert: async () => onFrame(Uint8Array.of(), 0), close: async () => {} }));
        const video = packet(VIDEO_PID, Uint8Array.of(7), true);
        expect((await filter.push(video.subarray(0, 100))).length).toBe(0);
        expect(await filter.push(video.subarray(100))).toEqual(video);
    });
});

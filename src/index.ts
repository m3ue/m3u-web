export { attachKind, attachStream } from './engine';
export { probeStreamKind, streamKindForFormat, streamKindForResponse } from './detect';
export { codecName, engineLabel } from './details';
export type { Attached, AttachOptions, Callbacks, Engine, PlaybackError, PlaybackErrorCode, StreamDetails, StreamKind } from './types';

/** This package's version. */
export const version: string = __M3U_WEB_VERSION__;

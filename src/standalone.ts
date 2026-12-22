/**
 * The engine for a page without a bundler (the M3U TV web build, whose Dart reaches it through
 * JS interop): loading this module defines `window.M3uWeb`. Load it as `<script type="module">`;
 * its `load` event fires once `M3uWeb` is there.
 */
import * as engine from './index';

declare global {
    interface Window {
        M3uWeb: typeof engine;
    }
}

window.M3uWeb = engine;

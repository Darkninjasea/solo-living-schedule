/// <reference types="vite/client" />

/** Build target: the normal web client, or the Claude edition that runs without a server. */
declare const __SLS_TARGET__: 'web' | 'claude';
/**
 * Where the Claude edition keeps data: Claude's storage, this device's IndexedDB (the free
 * installable on-device app), or localStorage for local testing.
 */
declare const __SLS_STORAGE__: 'claude' | 'device' | 'browser';
/** Changes with every build: starts a fresh offline cache after an update. */
declare const __SLS_BUILD_ID__: string;

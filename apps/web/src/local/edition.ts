/**
 * True in the on-device edition (the installable app with data in IndexedDB). Read through a
 * typeof check so modules shared with unit tests, which have no build constants, still load.
 */
export const ON_DEVICE = typeof __SLS_STORAGE__ !== 'undefined' && __SLS_STORAGE__ === 'device';

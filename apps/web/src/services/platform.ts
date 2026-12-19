/** True in the Claude edition: no server, no password, data kept in Claude's storage. */
export const IS_CLAUDE = __SLS_TARGET__ === 'claude';
/**
 * True in the on-device edition: the Claude edition's app, run from any static host (such as
 * GitHub Pages) as an installable app, with every record kept in this browser's IndexedDB.
 * It has no AI (that needs Claude) and its own backup and restore.
 */
export const IS_DEVICE = __SLS_STORAGE__ === 'device';

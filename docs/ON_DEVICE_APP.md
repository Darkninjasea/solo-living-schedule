# On-device app (GitHub Pages)

The free installable version of SOLO LIVING SCHEDULE: the Claude edition's app, built to run
from any static host with every record kept on the person's own phone or computer. No server,
no account, no Claude needed.

**Live app:** https://darkninjasea.github.io/solo-living-schedule/
**Site repository:** `Darkninjasea/solo-living-schedule`, branch `gh-pages` (mirrored on `main`)

## What it is

|                                       | On-device app                                                                                                   |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Screens and rules                     | The Claude edition's (see [CLAUDE_EDITION.md](CLAUDE_EDITION.md)): schedule to health, reports, automations     |
| Where data lives                      | This browser's IndexedDB: database `solo-living-schedule`, store `docs`, keys `profile` and `<collection>/<id>` |
| Several open windows                  | Kept in step through a BroadcastChannel (`sls-local-sync`)                                                      |
| Backup & Restore                      | One JSON file with every record (`solo-living-schedule-backup`, version 1); restore replaces everything         |
| Install                               | Web app manifest, icons and an install button in Settings when the browser offers one                           |
| Offline                               | A service worker keeps the whole app (every page's code, fonts and icons) after the first visit                 |
| AI                                    | Not available: it runs only in the Claude version. The app says so where AI would appear                        |
| Partner, Together, V2 server features | Not available, as in the Claude edition                                                                         |

The storage format is the one the first published version used, so an update keeps everything
people already saved. `tests/e2e/data/device-v1-records.json` holds records exactly as that
version wrote them, and `tests/e2e/device-edition.spec.ts` checks the app still opens them.

## Code

- `apps/web/vite.config.ts`, mode `device`: relative paths, bundled fonts, the manifest and icons
  from `apps/web/device/`, and `sw.js` from `apps/web/sw/sw-device.template.js` with the list of
  every built file.
- `apps/web/src/local/device-backend.ts`: the IndexedDB storage, a stand-in for the Claude host
  (downloads and install work; AI reports itself unavailable), and backup and restore.
- `IS_DEVICE` (`services/platform.ts`) and `ON_DEVICE` (`local/edition.ts`) switch the wording
  about where data is kept.

## Build, test and publish

```bash
npm run build:device -w @sls/web                 # → apps/web/dist-device
npx playwright test --project device-edition     # the Claude edition's tests plus device-only ones
scripts/publish-device.sh ../solo-living-schedule-site   # a checkout of the gh-pages branch
cd ../solo-living-schedule-site && git add -A && git commit -m "Update the app" && git push origin HEAD:gh-pages HEAD:main
```

`publish-device.sh` keeps the previous release's code files next to the new ones, so a window
that was open during the update can still load pages it hadn't opened yet. Pages GitHub has
already served may be cached for up to 10 minutes; the service worker checks for a new version
each time the app opens and switches to it at once.

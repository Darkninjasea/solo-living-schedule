# Windows app

The Windows app (`apps/desktop`) is an Electron window around the same web app and API. It
loads your own server's address, so the browser and the desktop app always have the same
features and the same data. What the desktop adds: a Start menu entry and installer, native
Windows notifications, a tray icon that keeps reminders coming when the window is closed,
and a first-run screen to choose the server.

## Using it

1. Run `SOLO-LIVING-SCHEDULE-Setup-<version>.exe` (or unzip the portable zip and run
   `SoloLivingSchedule.exe`).
2. On the first screen, enter your server's address, for example `https://mysls.duckdns.org`,
   and choose Connect. The app checks that a SOLO LIVING SCHEDULE server answers there, saves
   the address and opens it.
3. Sign in as you would in a browser.

- File → Change server… goes back to the first screen.
- Closing the window keeps the app in the tray (turn this off in the File menu). Quit from
  the tray or the File menu.
- When the server can't be reached, a local page says so, with Try again and Change server.
  Pages you opened before still work offline: see "Offline" below.
- Settings are stored in `%APPDATA%\SOLO LIVING SCHEDULE\settings.json` (the server address
  and the tray choice only). Sign-in cookies are kept by Electron and encrypted with Windows'
  own data protection (the cookie-encryption fuse).

The server address must use `https://`. Plain `http://` is accepted only for `localhost`
and private network addresses (192.168.x.x, 10.x.x.x and so on), for a home server.

## Security

The window shows a website, so it is locked down like a browser tab, not like a program:

| Rule                    | How                                                                                                                                                                                                                                                               |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No Node.js in the page  | `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`, `webviewTag: false`                                                                                                                                                                          |
| One small bridge        | The preload script exposes `window.slsDesktop` with four calls: whether it is the desktop app, app info, show a notification, and follow a notification click. The first-run and offline pages get a separate `slsSetup` bridge; the server's pages never see it. |
| Checked messages        | Every message from a page is checked: who sent it (the server's address for the app, the local files for setup) and what it holds.                                                                                                                                |
| Stays on your server    | The window navigates only to the server's origin and its own local pages. Links elsewhere open in the default browser (http, https and mailto only); anything else is refused.                                                                                    |
| No other permissions    | Only notifications are granted, and only to your server. Camera, microphone, location and the rest are refused.                                                                                                                                                   |
| No other sites          | Requests from the window to other origins are blocked.                                                                                                                                                                                                            |
| Content Security Policy | The server sends its own strict policy. A fallback policy is added to any page that has none, and the local pages carry their own.                                                                                                                                |
| Separate storage        | The app uses its own persistent partition (`persist:sls`), apart from other Electron apps.                                                                                                                                                                        |
| Hardened binary         | Electron fuses turn off `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS`, the inspector flags and loading code from outside the signed `app.asar`, and turn on asar integrity checks and cookie encryption.                                                                 |
| Secrets                 | The app holds no API keys. AI keys stay on the server, as in the browser.                                                                                                                                                                                         |

The rules live in `apps/desktop/main/policy.ts`, which has no Electron imports so it is unit
tested (`tests/unit/desktop-policy.test.ts`).

## Notifications

The web app asks the desktop bridge to show reminders as Windows notifications (instead of
browser alerts) when it runs inside the app. Clicking one brings the window forward and opens
the related page. Notifications are skipped while the window is in focus, because the app shows
them in its own list.

## Offline

These work in the browser and the desktop app alike:

- The app's files are kept by a service worker (`/sw.js`), so it opens without a connection.
  The service worker never stores API responses.
- The last data you saw (dashboard, schedule, tasks, notes, habits, household and more) is
  kept on the device for up to 7 days, and cleared when you sign out.
- Some changes made offline are saved on the device and sent when the connection returns:
  adding a task, completing or reopening a task, and adding an income or expense. A banner
  shows how many are waiting. Each change carries a unique key, so if a send is repeated the
  server applies it only once. Changes the server refuses are listed with Try again and
  Discard.
- Other changes need a connection; the app says so instead of pretending to save.

## Updates

The installer is built with `electron-updater`. When it is published with an update feed, the
app checks the feed at start and installs a newer version when it quits. A build without a feed
(the default) never checks. To publish one:

```bash
npx electron-builder --win -c.publish.provider=generic -c.publish.url=https://downloads.example.com/sls/
```

and upload the files from `apps/desktop/release` (the installer, `latest.yml` and the
`.blockmap`) to that address. The web app itself updates whenever the server is updated: the
desktop app always shows the server's current version.

## Building

On Windows (recommended):

```bash
npm ci
npm run dist:win -w @sls/desktop
```

The installer and a portable zip appear in `apps/desktop/release/`.

With GitHub Actions: the `Windows app` workflow (`.github/workflows/desktop.yml`) builds both on
`windows-latest` and attaches them as a build artifact. Run it from the Actions tab.

On Linux, electron-builder can make the portable zip without Wine:

```bash
cd apps/desktop
npm run build
npx electron-builder --win zip --x64
```

V2 Phase 6 (session 16): the portable zip was rebuilt with the current version (153 MB,
fuses applied) and the desktop e2e suite ran again under `xvfb-run` against the V2 server. The
app is a window onto your server, so V2 screens arrive with the server; nothing in the app
itself changed for V2.

The NSIS installer needs Wine on Linux and was not built in the development sandbox (Wine
crashed there); the zip was built and inspected there (fuses applied, product name set).

### Code signing

The builds are not signed. Windows SmartScreen will warn ("Windows protected your PC") until
the installer is signed with a code-signing certificate: choose More info → Run anyway, or set
`CSC_LINK` and `CSC_KEY_PASSWORD` when building to sign it.

## Development

```bash
npm run dev                                    # the server and web app
SLS_SERVER_URL=http://localhost:5173 npm run start -w @sls/desktop
```

## Tests

`tests/e2e/desktop.spec.ts` launches the real Electron app with Playwright (it needs a display;
CI and the sandbox use `xvfb-run -a`):

- First run: an empty or invalid address is refused, a wrong server is reported, the right one
  is saved and opened.
- Lockdown: no Node.js in the page, only the small bridge, navigation to other sites blocked,
  `window.open` to another site sent to the browser instead, other origins' requests blocked,
  notifications delivered through the bridge.
- Offline: with the server stopped, the offline page shows and Change server works.

Run them with:

```bash
xvfb-run -a npx playwright test --project desktop
```

# SOLO LIVING SCHEDULE for Windows

An Electron shell around the same web app and API: the window loads your own server, so the
desktop and the browser share every feature. See [docs/DESKTOP.md](../../docs/DESKTOP.md) for
how it works, how to build the installer and how it is secured.

- `main/main.ts`: the main process (window, rules, notifications, tray, menu, updates)
- `main/policy.ts`: the security rules, free of Electron so they are unit-tested
- `preload/preload.ts`: the only bridge to the page (context isolation, sandboxed)
- `renderer/`: the shell's own screens (first run, can't reach the server)
- `electron-builder.yml`: the Windows installer (NSIS)

```bash
npm run start -w @sls/desktop      # build and open (set SLS_SERVER_URL or choose a server)
npm run dist:win -w @sls/desktop   # the installer, in apps/desktop/release (best run on Windows)
```

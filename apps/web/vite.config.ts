import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const apiTarget = process.env.SLS_API_URL ?? 'http://127.0.0.1:4000';

/**
 * Page rules for a Claude artifact: no viewport-fit=cover (the iOS app would draw the page
 * under its top bar without safe-area padding) and a short description Claude uses to find it.
 */
const BUNDLED_FONTS = ['@fontsource-variable/sora', '@fontsource-variable/instrument-sans'];
const EMPTY_MODULE = '\0sls-no-bundled-font';
const GOOGLE_FONTS =
  '<link rel="preconnect" href="https://fonts.googleapis.com" />\n' +
  '    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />\n' +
  '    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400..700&family=Sora:wght@200..700&display=swap" />';

function claudePage(): Plugin {
  return {
    name: 'sls-claude-page',
    enforce: 'pre',
    // Claude pages load fonts from Google Fonts; the bundled font files are left out.
    resolveId(id) {
      return BUNDLED_FONTS.includes(id) ? EMPTY_MODULE : null;
    },
    load(id) {
      return id === EMPTY_MODULE ? 'export {};' : null;
    },
    transformIndexHtml(html) {
      return html
        .replace('</title>', `</title>\n    ${GOOGLE_FONTS}`)
        .replace(', viewport-fit=cover', '')
        .replace(/\n\s*<link rel="apple-touch-icon"[^>]*>/, '')
        .replace(
          '<title>SOLO LIVING SCHEDULE</title>',
          '<title>SOLO LIVING SCHEDULE</title>\n    <meta name="claude:search" content="A personal life-management app for one person: daily calendar and routines, tasks, finance, budgets, bills and savings, meal planning, nutrition, recipes, groceries, household chores, habits and goals, a sleep tracker and health records with a safety-first symptom checker. Dark glass interface in Manila time. Also known as a planner, schedule app, budget app or life organizer." />',
        );
    },
  };
}

/**
 * Writes sw.js for the web build: the build's id and the list of files to keep for offline use
 * (every script, style and font of this build, the page, and the icons). Also adds what makes the
 * site installable, which iPhones need before they allow alerts.
 */
function serviceWorker(buildId: string): Plugin {
  return {
    name: 'sls-service-worker',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace('<title>', `${WEB_HEAD}\n    <title>`);
    },
    generateBundle(_options, bundle) {
      const dir = new URL('./device/', import.meta.url);
      const manifest = JSON.parse(readFileSync(new URL('manifest.webmanifest', dir), 'utf8'));
      // The same app card as the on-device edition, at this site's own addresses.
      Object.assign(manifest, { id: '/', start_url: '/', scope: '/' });
      for (const s of manifest.shortcuts) s.url = `/${s.url.replace('./#', '')}`;
      this.emitFile({
        type: 'asset',
        fileName: 'manifest.webmanifest',
        source: JSON.stringify(manifest),
      });
      const icons = readdirSync(new URL('icons/', dir));
      for (const icon of icons) {
        this.emitFile({
          type: 'asset',
          fileName: `icons/${icon}`,
          source: readFileSync(new URL(`icons/${icon}`, dir)),
        });
      }
      const files = Object.keys(bundle)
        .filter((f) => !f.endsWith('.map') && f !== 'index.html' && f !== 'sw.js')
        // The 3D sign-in scene is useless offline, so it is not saved ahead of time.
        .filter((f) => !/\/scene-[^/]*\.js$/.test(f))
        .map((f) => `/${f}`);
      const precache = ['/', '/favicon.svg', '/apple-touch-icon.png', ...files];
      const source = readFileSync(new URL('./sw/sw.template.js', import.meta.url), 'utf8')
        .replace('__BUILD_ID__', buildId)
        .replace('__PRECACHE__', JSON.stringify(precache));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

const WEB_HEAD = `<link rel="manifest" href="/manifest.webmanifest" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black" />
    <meta name="apple-mobile-web-app-title" content="Solo Living" />`;

const DEVICE_HEAD = `
    <link rel="manifest" href="./manifest.webmanifest" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black" />
    <meta name="apple-mobile-web-app-title" content="Solo Living" />
    <script>
      window.__slsInstallPrompt = null;
      window.addEventListener('beforeinstallprompt', function (e) { window.__slsInstallPrompt = e; });
      window.addEventListener('appinstalled', function () { window.__slsInstallPrompt = null; });
      if ('serviceWorker' in navigator) {
        window.addEventListener('load', function () { navigator.serviceWorker.register('./sw.js').catch(function () {}); });
      }
    </script>`;

/**
 * The on-device edition: an installable app for any static host (GitHub Pages serves it from a
 * sub-path, so every address is relative). Adds the manifest, icons, install prompt capture and
 * a service worker that keeps the whole app for offline use. Fonts are bundled; their licence
 * notices are published in licenses/.
 */
function devicePage(buildId: string): Plugin {
  const dir = new URL('./device/', import.meta.url);
  return {
    name: 'sls-device-page',
    transformIndexHtml(html) {
      return html
        .replace(', viewport-fit=cover', '')
        .replace(
          '<title>SOLO LIVING SCHEDULE</title>',
          `<title>SOLO LIVING SCHEDULE</title>${DEVICE_HEAD}`,
        );
    },
    generateBundle(_options, bundle) {
      // Manifest, icons and font licence notices, as they are in apps/web/device.
      const extra = readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => relative(fileURLToPath(dir), join(entry.parentPath, entry.name)))
        .map((f) => f.split(sep).join('/'));
      for (const fileName of extra) {
        this.emitFile({ type: 'asset', fileName, source: readFileSync(new URL(fileName, dir)) });
      }
      const files = [
        ...Object.keys(bundle).filter((f) => !f.endsWith('.map') && f !== 'index.html'),
        ...extra.filter((f) => !f.startsWith('licenses/')),
        'favicon.svg',
        'apple-touch-icon.png',
      ];
      const precache = ['./', ...[...new Set(files)].sort().map((f) => `./${f}`)];
      const source = readFileSync(new URL('./sw/sw-device.template.js', import.meta.url), 'utf8')
        .replace('__VERSION__', buildId)
        .replace('__PRECACHE__', JSON.stringify(precache, null, 0));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

// Modes:
// - default: the web client for the Express server.
// - claude: the Claude edition, published as a Claude artifact; data in Claude's storage.
// - claude-local: the Claude edition with localStorage instead, for local runs and tests.
// - device: the Claude edition's app as a free installable app for any static host (GitHub
//   Pages), with every record in this browser's IndexedDB.
export default defineConfig(({ mode }) => {
  const device = mode === 'device';
  const claude = mode === 'claude' || mode === 'claude-local' || device;
  const buildId = Date.now().toString(36);
  return {
    plugins: [
      react(),
      tailwindcss(),
      ...(device ? [devicePage(buildId)] : claude ? [claudePage()] : [serviceWorker(buildId)]),
    ],
    // Artifacts are served from their own path, so assets load relatively.
    base: claude ? './' : '/',
    define: {
      __SLS_TARGET__: JSON.stringify(claude ? 'claude' : 'web'),
      __SLS_STORAGE__: JSON.stringify(mode === 'claude' ? 'claude' : device ? 'device' : 'browser'),
      __SLS_BUILD_ID__: JSON.stringify(buildId),
    },
    // The dev server proxies /api to the Express backend, so the browser sees a single origin
    // and the SameSite=Strict session cookie works without any CORS configuration.
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: { '/api': { target: apiTarget, changeOrigin: false } },
    },
    preview: {
      host: '127.0.0.1',
      port: 4173,
      proxy: { '/api': { target: apiTarget, changeOrigin: false } },
    },
    build: {
      target: 'es2022',
      outDir:
        mode === 'claude'
          ? 'dist-claude'
          : mode === 'claude-local'
            ? 'dist-claude-local'
            : device
              ? 'dist-device'
              : 'dist',
      // Source maps would be published with the artifact; keep them for the web build only.
      sourcemap: !claude,
      // The in-page editions load their files one request at a time from a static host: keep pages
      // separate, but put the libraries and small shared pieces in a few files, not a hundred.
      ...(claude && {
        rolldownOptions: {
          output: {
            codeSplitting: {
              groups: [
                { name: 'icons', test: /node_modules[\\/]lucide-react/, priority: 3 },
                {
                  name: 'vendor',
                  test: /node_modules[\\/](react|react-dom|scheduler|react-router|@radix-ui|@floating-ui|@tanstack|sonner|tailwind-merge|clsx|react-remove-scroll|zustand)/,
                  priority: 2,
                },
                {
                  name: 'shared',
                  test: /(packages[\\/](shared|ui)|web[\\/]src[\\/](hooks|services|lib|stores))[\\/]/,
                  priority: 1,
                },
              ],
            },
          },
        },
      }),
    },
  };
});

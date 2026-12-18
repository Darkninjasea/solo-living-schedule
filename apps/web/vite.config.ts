import { readFileSync } from 'node:fs';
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
 * (every script, style and font of this build, the page, and the icons).
 */
function serviceWorker(buildId: string): Plugin {
  return {
    name: 'sls-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle)
        .filter((f) => !f.endsWith('.map') && f !== 'index.html' && f !== 'sw.js')
        .map((f) => `/${f}`);
      const precache = ['/', '/favicon.svg', '/apple-touch-icon.png', ...files];
      const source = readFileSync(new URL('./sw/sw.template.js', import.meta.url), 'utf8')
        .replace('__BUILD_ID__', buildId)
        .replace('__PRECACHE__', JSON.stringify(precache));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

// Modes:
// - default: the web client for the Express server.
// - claude: the Claude edition, published as a Claude artifact; data in Claude's storage.
// - claude-local: the Claude edition with localStorage instead, for local runs and tests.
export default defineConfig(({ mode }) => {
  const claude = mode === 'claude' || mode === 'claude-local';
  const buildId = Date.now().toString(36);
  return {
    plugins: [react(), tailwindcss(), ...(claude ? [claudePage()] : [serviceWorker(buildId)])],
    // Artifacts are served from their own path, so assets load relatively.
    base: claude ? './' : '/',
    define: {
      __SLS_TARGET__: JSON.stringify(claude ? 'claude' : 'web'),
      __SLS_STORAGE__: JSON.stringify(mode === 'claude' ? 'claude' : 'browser'),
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
        mode === 'claude' ? 'dist-claude' : mode === 'claude-local' ? 'dist-claude-local' : 'dist',
      // Source maps would be published with the artifact; keep them for the web build only.
      sourcemap: !claude,
    },
  };
});

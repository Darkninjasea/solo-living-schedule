import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/sora';
import '@fontsource-variable/instrument-sans';
import './styles/index.css';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { applyMotionProfile } from './lib/motion';
import { reloadForUpdateOnce } from './components/stale-chunks';

// After a deploy, an open page may ask for code files that no longer exist: reload once.
window.addEventListener('vite:preloadError', (event) => {
  // The sign-in scene is decoration with its own fallback: never reload over a half-typed form.
  if (/\/scene-[^/]*\.js/.test(event.payload.message)) return;
  if (reloadForUpdateOnce()) event.preventDefault();
});

applyMotionProfile();

const root = document.getElementById('root');
if (!root) throw new Error('Root element #root is missing from index.html');

if (__SLS_TARGET__ === 'claude') {
  // The Claude edition loads its in-page data layer only in that build.
  const { ClaudeRoot } = await import('./claude/ClaudeRoot');
  createRoot(root).render(
    <StrictMode>
      <ClaudeRoot />
    </StrictMode>,
  );
} else {
  // The installed app shell, for opening without a connection (production builds only).
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    });
  }
  createRoot(root).render(
    <StrictMode>
      <ErrorBoundary scope="app">
        <App />
      </ErrorBoundary>
    </StrictMode>,
  );
}

// SOLO LIVING SCHEDULE service worker: lets the app open and work with no internet.
const VERSION = '53cdbdb59da1';
const APP_CACHE = `sls-app-${VERSION}`;
const PRECACHE = [
"./",
"./apple-touch-icon.png",
"./assets/App-CFxvKJ-I.js",
"./assets/AssistantPage-B0iao_Vq.js",
"./assets/AuthLayout-643kr5Dx.js",
"./assets/BackupPage-C0aoKpb4.js",
"./assets/BillsPage-CIdhCh_2.js",
"./assets/BrandMark-Cy12EI5y.js",
"./assets/BudgetPage-BTP3Tedd.js",
"./assets/ClaudeRoot-D55qR9LB.js",
"./assets/CommandCenterPage-DVnq4iXr.js",
"./assets/CookingPage-CbwcxCYx.js",
"./assets/DashboardPage-CSjBAovI.js",
"./assets/FinancePage-5sK23e3E.js",
"./assets/GoalsPage-9FS0t3fX.js",
"./assets/GroceriesPage-CIjsIqYC.js",
"./assets/HabitsPage-Cdv1bzHE.js",
"./assets/HealthPage-Be-s7ISd.js",
"./assets/HouseholdPage-CBLj54pA.js",
"./assets/JoinPage-BO1EyRle.js",
"./assets/LoginPage-BezQhLKb.js",
"./assets/MealPlannerPage-CFHgaG-_.js",
"./assets/ModulePage-Cpm86ndR.js",
"./assets/NotFoundPage-YTRClcVs.js",
"./assets/NotesPage-BL7mZZ20.js",
"./assets/NotificationsPage-D5M8nBCt.js",
"./assets/NutritionPage-Da9gHG59.js",
"./assets/OccurrenceDialog--F9YTCmI.js",
"./assets/PageTitle-Dqem3pxz.js",
"./assets/RecipesPage-CEBRM7Vq.js",
"./assets/ReportsPage-DUkLjuu2.js",
"./assets/SavingsPage-ffzA6Nhp.js",
"./assets/SchedulePage-CBH3NMVw.js",
"./assets/SettingsPage-CE9RZ7zA.js",
"./assets/SetupPage-Bsaevgvk.js",
"./assets/SleepPage-DyYVePWC.js",
"./assets/TaskDialog-B1G-Jd8C.js",
"./assets/TasksPage-DlexvR1g.js",
"./assets/ai-status-BkZ_Jdfw.js",
"./assets/ai-ui-4wpTdaFA.js",
"./assets/alarm-clock-B8zdqawh.js",
"./assets/alert-DJWDCAdS.js",
"./assets/api-error-DtUJ2d82.js",
"./assets/archive-cgfGpppt.js",
"./assets/assistant-s60d-5y-.js",
"./assets/auth-B04qtN1P.js",
"./assets/backend-B242IyK6.js",
"./assets/backend-h76YNW0c.js",
"./assets/badge-B8gmINVs.js",
"./assets/browser-notifications-C1pVVRsQ.js",
"./assets/button-C5pDQRNl.js",
"./assets/calendar-clock-5tlk6G-7.js",
"./assets/calendar-utils-DcWP5Y2U.js",
"./assets/chevron-right-ZJykaUEJ.js",
"./assets/chunk-Z7SQORRT-Dfz9JzVm.js",
"./assets/clipboard-list-unCJMFJt.js",
"./assets/cooking-C1PPY1S8.js",
"./assets/copy-DM3P7G5e.js",
"./assets/createLucideIcon-TCGQDLNG.js",
"./assets/dashboard-DoPk3L83.js",
"./assets/dialog-Bn9d-oxr.js",
"./assets/dist-C1eT9VMz.js",
"./assets/dist-Dl7elnDQ.js",
"./assets/download-B64BXA_M.js",
"./assets/dropdown-menu-BpJ0SPx5.js",
"./assets/external-link-0_nUyXrG.js",
"./assets/finance-BEe4GRaJ.js",
"./assets/finance-ui-Clsen_v-.js",
"./assets/form-controls-3UYAWGYb.js",
"./assets/habits-BwdrAaPT.js",
"./assets/habits-CMueomeq.js",
"./assets/health-C9auBhyl.js",
"./assets/household-CVXQGHIn.js",
"./assets/household-tD8Nltxh.js",
"./assets/index-5mOp9pQh.js",
"./assets/index-Cqe0scmB.css",
"./assets/kitchen-CtDIIkzt.js",
"./assets/kitchen-lu8DK6Fv.js",
"./assets/minus-BWpnOTkF.js",
"./assets/misc-DRDWjJW5.js",
"./assets/module-icons-CI7q8nTO.js",
"./assets/modules-Bl-7_D0M.js",
"./assets/navigation-IJmzquNo.js",
"./assets/notebook-pen-D_3PEUnn.js",
"./assets/nutrition-ui-9mmKz4TJ.js",
"./assets/partner-DPjjvmUM.js",
"./assets/partner-XgDD0_P8.js",
"./assets/pencil-CY0gK9ET.js",
"./assets/people-CzcBcUKh.js",
"./assets/play-DsE0ak2-.js",
"./assets/plus-DUaWlEIw.js",
"./assets/query-client-CX9bTCzA.js",
"./assets/reports-YXpf2kMf.js",
"./assets/rotate-ccw-clock-Crt6IRXO.js",
"./assets/rotate-ccw-q2vFHVLd.js",
"./assets/router-BMsbKxPM.js",
"./assets/runtime-B2TX083_.js",
"./assets/save-file-Cb18tE8v.js",
"./assets/scheduling-BV1FqDMt.js",
"./assets/schemas-CwrLpzjz.js",
"./assets/search-xQnP6W-v.js",
"./assets/settings-CC-f8NOF.js",
"./assets/shield-check-DhR61TFl.js",
"./assets/sleep-BLnDUcKi.js",
"./assets/sleep-KkM6PnoM.js",
"./assets/sleep-ui-DDeMJDl-.js",
"./assets/sparkles-B26tut94.js",
"./assets/star-Dx08jUg8.js",
"./assets/switch-CutyEIkz.js",
"./assets/task-utils-DL6MubKu.js",
"./assets/time-4QX2iggG.js",
"./assets/timer-BcLv4Grk.js",
"./assets/trash-DffXhjpk.js",
"./assets/triangle-exclamation-point-BLFzqfLD.js",
"./assets/undo-2-DLMIVwD6.js",
"./assets/useAccess-kekJ4MGe.js",
"./assets/useAuth-B6uybB0h.js",
"./assets/useFormErrors-DB1VpLOk.js",
"./assets/useMutation-CNwYHCDr.js",
"./assets/useNotifications-C5XaZVqL.js",
"./assets/useNow-CQnSr9fh.js",
"./assets/useOffline-BzxtrnqJ.js",
"./assets/useSchedule-C-PPWXri.js",
"./favicon.svg",
"./fonts/fonts.css",
"./fonts/instrument-sans-latin-ext-wght-normal.woff2",
"./fonts/instrument-sans-latin-wght-normal.woff2",
"./fonts/sora-latin-ext-wght-normal.woff2",
"./fonts/sora-latin-wght-normal.woff2",
"./icons/icon-192.png",
"./icons/icon-512.png",
"./icons/icon-maskable-192.png",
"./icons/icon-maskable-512.png",
"./manifest.webmanifest"
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('sls-app-') && k !== APP_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin !== self.location.origin) return;

  // The page itself: try the network first so updates arrive, fall back to the saved copy offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => { const copy = res.clone(); caches.open(APP_CACHE).then((c) => c.put('./', copy)); return res; })
        .catch(() => caches.match('./', { cacheName: APP_CACHE }).then((r) => r || caches.match(req))),
    );
    return;
  }

  // Built files have unique names, so the saved copy is always right.
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(APP_CACHE).then((c) => c.put(req, copy)); }
      return res;
    })),
  );
});

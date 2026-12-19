// SOLO LIVING SCHEDULE service worker: lets the app open and work with no internet.
const VERSION = 'mxugyq0k';
const APP_CACHE = `sls-app-${VERSION}`;
const PRECACHE = ["./","./apple-touch-icon.png","./assets/AccountPages-DjSH8_Cd.js","./assets/App-BcEoKJh6.js","./assets/AssistantPage-D4e9586G.js","./assets/AuthLayout-C72Dpdfe.js","./assets/Avatar-BXj6S0vw.js","./assets/BackupPage-DHFSXgln.js","./assets/BillsPage-g6i11v78.js","./assets/BrandMark-BoEFeb0A.js","./assets/BudgetPage-tc6T5F9v.js","./assets/ClaudeRoot-Dsq5em9b.js","./assets/CommandCenterPage-5bvTFg5-.js","./assets/CookingPage-DknBp8qv.js","./assets/DashboardPage-Br6dRBGg.js","./assets/EventDialog-CBy3qJo_.js","./assets/FinancePage-LTCEeRsN.js","./assets/GoalsPage-BZimCpD6.js","./assets/GroceriesPage-BW6d2u0c.js","./assets/HabitsPage-4V6Jrr6-.js","./assets/HealthPage-DmJf3bRY.js","./assets/HouseholdPage-DPMD8hjR.js","./assets/JoinPage-D_rFZmDZ.js","./assets/LoginPage-BjiyhwDY.js","./assets/MealPlannerPage-BfZ7JKoB.js","./assets/ModulePage-DEGlG1hK.js","./assets/NotFoundPage-AqKJRd8g.js","./assets/NotesPage-CGHYMEiD.js","./assets/NotificationsPage-guTkmPMH.js","./assets/NutritionPage-DU-JfLl1.js","./assets/OccurrenceDialog-D7KOtaH0.js","./assets/OnboardingPage-1raWJp7U.js","./assets/PageTitle-CjANPQTK.js","./assets/RecipesPage-CnwasS9V.js","./assets/RecordActivity-DhFv6gD1.js","./assets/RegisterPage-DTIwZpQN.js","./assets/ReportsPage-CCkOQW1l.js","./assets/SavingsPage-sTlxBKLJ.js","./assets/SchedulePage-BLKLvCca.js","./assets/SettingsPage-Dc6d5BYE.js","./assets/SetupPage-BoBrMp88.js","./assets/SharedExpensesPage-D5-tVc8-.js","./assets/SleepPage-75GWSO-G.js","./assets/TaskDialog-CBzJa14d.js","./assets/TasksPage-CT7wsOeT.js","./assets/TogetherPage-C6JkIo0K.js","./assets/WellnessPage-Cp2kLsj2.js","./assets/ai-status-B9mpT-MX.js","./assets/ai-ui-Bj1mNlfI.js","./assets/alarm-clock-CRSfsD72.js","./assets/alert-DX6XjKti.js","./assets/api-error-Cqr9mLAg.js","./assets/archive-BEIixQFV.js","./assets/arrow-right-ehw9uZcl.js","./assets/assistant-D_MkxmXS.js","./assets/auth-BTMC56n0.js","./assets/backend-C_AhHrws.js","./assets/badge-CimE_FfZ.js","./assets/browser-notifications-C1pVVRsQ.js","./assets/calendar-clock-DaXML2xt.js","./assets/calendar-utils-0qcVFSej.js","./assets/camera-BDCwq3gu.js","./assets/chevron-right-C-MC0-lb.js","./assets/chunk-Z7SQORRT-GGfpVFxw.js","./assets/clipboard-list-BzbSDDCk.js","./assets/clock-PnoNdNDA.js","./assets/cooking-gSHkz7Om.js","./assets/copy-v6jZVt4i.js","./assets/createLucideIcon-D_mOygrj.js","./assets/dashboard-D6i659ou.js","./assets/device-backend-BOBg3BNp.js","./assets/device-backend-cEC0dS58.js","./assets/dist-BQW8L1rN.js","./assets/dist-BZzXTj3y.js","./assets/download-Dita0_SQ.js","./assets/dropdown-menu-BckVMOq8.js","./assets/endpoints-Wm86YjSi.js","./assets/external-link-DQu94loT.js","./assets/finance-DC4LYDdx.js","./assets/finance-ui-C7Lau6F3.js","./assets/flame-CLzYgH5N.js","./assets/form-controls-cJQS-rvq.js","./assets/habits--juHuS7w.js","./assets/habits-BxdQUWTQ.js","./assets/hand-coins-VqflwjXn.js","./assets/health-DC_8b3re.js","./assets/heart-handshake-rUb1407u.js","./assets/household-BeXyGtqG.js","./assets/household-_-aOxiGa.js","./assets/index-CDbtT247.js","./assets/index-CwBTIpwS.css","./assets/info-DSCj-GaO.js","./assets/instrument-sans-latin-ext-wght-normal-B5bTHO_g.woff2","./assets/instrument-sans-latin-wght-normal-BbzFLZTg.woff2","./assets/kitchen-C7N8vEo3.js","./assets/kitchen-CM6hjFDh.js","./assets/lock-CIfDRuAN.js","./assets/log-in-6wHFYVWd.js","./assets/minus-BWVKbpV3.js","./assets/module-icons-f9vR6wyk.js","./assets/modules-CkcXcJVO.js","./assets/navigation-ChzdW6FY.js","./assets/notebook-pen-CxkMx_HN.js","./assets/nutrition-ui-BmSPhVQR.js","./assets/partner-D3aI2OWj.js","./assets/partner-DdpM4zN0.js","./assets/pencil-D5BYueWD.js","./assets/personal-RRL6F_fw.js","./assets/personal-UOpuZ-De.js","./assets/planner-Dn3lotZr.js","./assets/play-C0ZSlxW_.js","./assets/plus-C9xiZDj0.js","./assets/preload-helper-DUTjbZNf.js","./assets/reports-DMCkYcpr.js","./assets/rotate-ccw-clock-cq1dYKAI.js","./assets/rotate-ccw-hIdAohKl.js","./assets/router-Dgm4KCO0.js","./assets/runtime-lXxkZx5-.js","./assets/save-file-CftPgzLG.js","./assets/scheduling-BIJ8F-A1.js","./assets/schemas-CwrLpzjz.js","./assets/search-BAHspJ8G.js","./assets/send-qeMQmLIg.js","./assets/session-CKPWSMcR.js","./assets/settings-BEzQ2alB.js","./assets/settings-By0NU7zB.js","./assets/sharing-C03uAA_h.js","./assets/shield-check-DKzb_gCH.js","./assets/sleep-DAHFjg1Q.js","./assets/sleep-DE4T0YJd.js","./assets/sleep-ui-DtVPsgsz.js","./assets/sora-latin-ext-wght-normal-CawQDOvP.woff2","./assets/sora-latin-wght-normal-DdqRvwsR.woff2","./assets/sparkles-1ZuY2Tu8.js","./assets/star-D8j-Y0y9.js","./assets/switch-BZ3Drse8.js","./assets/swords-B32XcnJc.js","./assets/task-utils-BtWr81wY.js","./assets/time-EIwKDmsB.js","./assets/timer-B-eGcA6N.js","./assets/trash-DrLE-35m.js","./assets/triangle-exclamation-point-DlQ9AcbM.js","./assets/undo-2-CkgFTXTD.js","./assets/useAccess-lJk0zjtq.js","./assets/useAuth-DJU3jYaP.js","./assets/useFormErrors-BDYZnuH6.js","./assets/useNotifications-Cv_VFOSl.js","./assets/useNow-BpSzAx46.js","./assets/useOffline-dEHLSA7h.js","./assets/usePeople-qaKlOELd.js","./assets/useQuery-yj7BQV8L.js","./assets/useSchedule-CM-Wl8No.js","./assets/user-round-jXkbSOGk.js","./assets/user-round-plus-BWe_8V3S.js","./favicon.svg","./icons/icon-192.png","./icons/icon-512.png","./icons/icon-maskable-192.png","./icons/icon-maskable-512.png","./manifest.webmanifest"];
const SCOPE = new URL('./', self.location.href).pathname;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(APP_CACHE)
      .then((c) => c.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('sls-app-') && k !== APP_CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin !== self.location.origin) return;

  // The page itself: try the network first so updates arrive, fall back to the saved copy offline.
  // Only the app's own page is kept; opening any other file directly goes to the network.
  if (req.mode === 'navigate') {
    if (url.pathname !== SCOPE && url.pathname !== `${SCOPE}index.html`) return;
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(APP_CACHE).then((c) => c.put('./', copy));
          }
          return res;
        })
        .catch(() =>
          caches
            .match('./', { cacheName: APP_CACHE, ignoreVary: true })
            .then((r) => r || caches.match(req, { ignoreVary: true })),
        ),
    );
    return;
  }

  // Built files have unique names, so the saved copy is always right.
  event.respondWith(
    // Hosts may add Vary headers (Origin, Accept-Encoding); the files never change, so ignore them.
    caches.match(req, { ignoreSearch: true, ignoreVary: true }).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(APP_CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});

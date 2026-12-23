import { create } from 'zustand';

const SIDEBAR_KEY = 'sls.sidebar';

/** A per-device convenience, so the browser's storage is enough; without it, it lasts the visit. */
function readCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === 'collapsed';
  } catch {
    return false;
  }
}

function saveCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(SIDEBAR_KEY, collapsed ? 'collapsed' : 'open');
  } catch {
    // Private mode: nothing to keep.
  }
}

interface UiState {
  /** Mobile navigation drawer. */
  navOpen: boolean;
  setNavOpen: (open: boolean) => void;
  /** Desktop sidebar reduced to icons. */
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  /** Search and jump. */
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  /** Notification panel. */
  alertsOpen: boolean;
  setAlertsOpen: (open: boolean) => void;
  /** Just signed in: the day's ring completes over the dashboard (ArrivalRing). */
  arriving: boolean;
  setArriving: (arriving: boolean) => void;
}

export const useUiStore = create<UiState>((set) => ({
  navOpen: false,
  setNavOpen: (navOpen) => set({ navOpen }),
  sidebarCollapsed: readCollapsed(),
  toggleSidebar: () =>
    set((s) => {
      saveCollapsed(!s.sidebarCollapsed);
      return { sidebarCollapsed: !s.sidebarCollapsed };
    }),
  searchOpen: false,
  setSearchOpen: (searchOpen) => set({ searchOpen }),
  alertsOpen: false,
  setAlertsOpen: (alertsOpen) => set({ alertsOpen }),
  arriving: false,
  setArriving: (arriving) => set({ arriving }),
}));

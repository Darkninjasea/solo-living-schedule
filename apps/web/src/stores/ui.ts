import { create } from 'zustand';

const SIDEBAR_KEY = 'sls.sidebar';
const FOLDED_KEY = 'sls.folded';

function readFolded(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(FOLDED_KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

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
  /** Dashboard cards folded to their titles on this device. Order and size are on the server. */
  folded: string[];
  toggleFolded: (id: string) => void;
  /** The assistant's floating panel. */
  assistantOpen: boolean;
  setAssistantOpen: (open: boolean) => void;
  /** Search and jump. */
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  /** Notification panel. */
  alertsOpen: boolean;
  setAlertsOpen: (open: boolean) => void;
  /** Just signed in: the day's ring completes over the dashboard, or the light of the 3D scene clears (ArrivalRing). */
  /** The sign-in scene fills the page, so the living background can rest. */
  covered: boolean;
  setCovered: (covered: boolean) => void;
  arriving: Arrival;
  setArriving: (arriving: Arrival) => void;
}

/** How signing in ends: the drawn ring, or the light the sign-in scene flew into. */
export type Arrival = false | 'ring' | 'light';

export const useUiStore = create<UiState>((set) => ({
  navOpen: false,
  setNavOpen: (navOpen) => set({ navOpen }),
  sidebarCollapsed: readCollapsed(),
  toggleSidebar: () =>
    set((s) => {
      saveCollapsed(!s.sidebarCollapsed);
      return { sidebarCollapsed: !s.sidebarCollapsed };
    }),
  folded: readFolded(),
  toggleFolded: (id) =>
    set((s) => {
      const folded = s.folded.includes(id) ? s.folded.filter((x) => x !== id) : [...s.folded, id];
      try {
        localStorage.setItem(FOLDED_KEY, JSON.stringify(folded));
      } catch {
        // Private mode: nothing to keep.
      }
      return { folded };
    }),
  assistantOpen: false,
  setAssistantOpen: (assistantOpen) => set({ assistantOpen }),
  searchOpen: false,
  setSearchOpen: (searchOpen) => set({ searchOpen }),
  alertsOpen: false,
  setAlertsOpen: (alertsOpen) => set({ alertsOpen }),
  covered: false,
  setCovered: (covered) => set({ covered }),
  arriving: false,
  setArriving: (arriving) => set({ arriving }),
}));

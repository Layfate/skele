"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

// UI-only state. Server data lives in TanStack Query — never mirror it here.
type UIState = {
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  mobileSidebarOpen: boolean;
  /** Expanded page-tree nodes, keyed by page id. */
  expanded: Record<string, boolean>;
  commandOpen: boolean;
  /** What the right-hand panel shows; null when it's closed. */
  panel: Panel | null;
  panelWidth: number;
  toggleSidebar: () => void;
  setSidebarCollapsed: (v: boolean) => void;
  setSidebarWidth: (w: number) => void;
  setMobileSidebarOpen: (v: boolean) => void;
  setExpanded: (id: string, open: boolean) => void;
  setCommandOpen: (v: boolean) => void;
  setPanel: (p: Panel | null) => void;
  togglePanel: (p: Panel) => void;
  setPanelWidth: (w: number) => void;
  /** Closes the page list when it and the panel no longer both fit. */
  fit: () => void;
};

export type Panel = "chat" | "music";

export const SIDEBAR_MIN = 220;
export const SIDEBAR_MAX = 420;
export const PANEL_MIN = 320;
export const PANEL_MAX = 620;

/** Below this width the page list and the right-hand panel don't both fit beside a page. */
const ROOM_FOR_BOTH = 1180;
const tight = () => typeof window !== "undefined" && window.innerWidth < ROOM_FOR_BOTH;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(v)));

export const useUI = create<UIState>()(
  persist(
    (set, get) => ({
      sidebarCollapsed: false,
      sidebarWidth: 260,
      mobileSidebarOpen: false,
      expanded: {},
      commandOpen: false,
      panel: null,
      panelWidth: 380,
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed, panel: s.sidebarCollapsed && tight() ? null : s.panel })),
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      setSidebarWidth: (w) => set({ sidebarWidth: clamp(w, SIDEBAR_MIN, SIDEBAR_MAX) }),
      setMobileSidebarOpen: (mobileSidebarOpen) => set({ mobileSidebarOpen }),
      setExpanded: (id, open) =>
        set((s) => {
          const expanded = { ...s.expanded };
          if (open) expanded[id] = true;
          else delete expanded[id];
          return { expanded };
        }),
      setCommandOpen: (commandOpen) => set({ commandOpen }),
      setPanel: (panel) => set((s) => ({ panel, sidebarCollapsed: panel && tight() ? true : s.sidebarCollapsed })),
      fit: () => get().panel && !get().sidebarCollapsed && tight() && set({ sidebarCollapsed: true }),
      togglePanel: (p) => get().setPanel(get().panel === p ? null : p),
      setPanelWidth: (w) => set({ panelWidth: clamp(w, PANEL_MIN, PANEL_MAX) }),
    }),
    {
      name: "skele-ui",
      partialize: (s) => ({ sidebarCollapsed: s.sidebarCollapsed, sidebarWidth: s.sidebarWidth, expanded: s.expanded, panel: s.panel, panelWidth: s.panelWidth }),
    },
  ),
);

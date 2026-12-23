"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useUI } from "@/stores/ui";
import { useIsMobile } from "@/hooks/use-media-query";
import { routes } from "@/lib/routes";
import { workspaceStore } from "@/data/registry";
import { SNAPSHOT_INTERVAL_MS, takeSnapshot } from "@/data/snapshots";
import { useAppearanceSync } from "@/features/settings/hooks";
import { useCurrentWorkspaceId, useWorkspace } from "@/features/workspaces/hooks";
import { CommandPalette } from "@/features/search/components/command-palette";
import { SpotifyFloatingPlayer } from "@/features/spotify/components/spotify-player";
import { MobileSidebar, Sidebar } from "./sidebar";
import { PanelContent, SidePanel } from "./side-panel";
import { WorkspaceProvider } from "./workspace-context";
import { useShortcuts } from "./shortcuts";

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const current = useCurrentWorkspaceId();
  const workspace = useWorkspace(current.data);
  const isMobile = useIsMobile();
  const mobileOpen = useUI((s) => s.mobileSidebarOpen);
  const setMobileOpen = useUI((s) => s.setMobileSidebarOpen);
  const panel = useUI((s) => s.panel);
  const setPanel = useUI((s) => s.setPanel);
  useAppearanceSync();
  useShortcuts();
  useMakeRoom(isMobile);
  useCrossTabSync(current.data ?? null);
  useAutoSnapshots(current.data ?? null);

  useEffect(() => {
    // First launch (or every workspace deleted): show the welcome screen.
    if (current.isSuccess && !current.data) router.replace(routes.welcome);
  }, [current.isSuccess, current.data, router]);

  if (!workspace.data) return <ShellSkeleton />;

  return (
    <WorkspaceProvider workspace={workspace.data}>
      <div className="flex h-full bg-sidebar">
        <Sidebar />
        {isMobile && (
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetContent side="left" className="bg-sidebar p-0 data-[side=left]:w-[min(21rem,88vw)]" showCloseButton={false}>
              <SheetTitle className="sr-only">Navigation</SheetTitle>
              <MobileSidebar onNavigate={() => setMobileOpen(false)} />
            </SheetContent>
          </Sheet>
        )}
        {/* The page is a sheet of paper lying on the desk. */}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-background md:m-2 md:ml-0 md:rounded-2xl">{children}</main>
        {!isMobile && <SidePanel />}
        {isMobile && (
          <Sheet open={!!panel} onOpenChange={(open) => !open && setPanel(null)}>
            <SheetContent side="right" className="p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md" showCloseButton={false}>
              <SheetTitle className="sr-only">{panel === "music" ? "Music" : "Chat"}</SheetTitle>
              {panel && <PanelContent panel={panel} />}
            </SheetContent>
          </Sheet>
        )}
      </div>
      <CommandPalette />
      <SpotifyFloatingPlayer />
    </WorkspaceProvider>
  );
}

/** Keeps the page readable as the window shrinks: the page list makes room for the panel. */
function useMakeRoom(isMobile: boolean) {
  useEffect(() => {
    // On a phone the panel covers everything, so it never opens by itself.
    if (isMobile) useUI.getState().setPanel(null);
    const fit = () => useUI.getState().fit();
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [isMobile]);
}

/** Other tabs/windows of Skele refresh their data when this one writes (and vice versa). */
function useCrossTabSync(workspaceId: string | null) {
  const qc = useQueryClient();
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel("skele-changes");
    channel.onmessage = (e: MessageEvent<{ workspaceId?: string }>) => {
      if (!e.data?.workspaceId || e.data.workspaceId === workspaceId) qc.invalidateQueries();
    };
    const unsubscribe = qc.getMutationCache().subscribe((event) => {
      if (event.type === "updated" && event.mutation.state.status === "success") {
        channel.postMessage({ workspaceId });
      }
    });
    return () => {
      unsubscribe();
      channel.close();
    };
  }, [qc, workspaceId]);
}

/** Takes a recovery snapshot every few minutes while changes are being made. */
function useAutoSnapshots(workspaceId: string | null) {
  const qc = useQueryClient();
  const dirty = useRef(false);
  useEffect(() => {
    if (!workspaceId) return;
    const unsubscribe = qc.getMutationCache().subscribe((event) => {
      if (event.type === "updated" && event.mutation.state.status === "success") dirty.current = true;
    });
    const timer = setInterval(() => {
      if (!dirty.current || document.visibilityState === "hidden") return;
      dirty.current = false;
      takeSnapshot(workspaceStore(workspaceId)).catch((e) => console.warn("[skele] snapshot failed", e));
    }, SNAPSHOT_INTERVAL_MS);
    return () => {
      unsubscribe();
      clearInterval(timer);
    };
  }, [qc, workspaceId]);
}

export function ShellSkeleton() {
  return (
    <div className="flex h-full bg-sidebar" aria-busy="true" aria-label="Loading workspace">
      <div className="hidden w-[76px] shrink-0 flex-col items-center gap-5 py-3 md:flex">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} className="size-9 rounded-xl" />
        ))}
      </div>
      <div className="flex-1 space-y-4 bg-background p-12 md:m-2 md:ml-0 md:rounded-2xl">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-4 w-full max-w-xl" />
        <Skeleton className="h-4 w-full max-w-lg" />
      </div>
    </div>
  );
}

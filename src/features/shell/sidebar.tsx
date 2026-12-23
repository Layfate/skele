"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown, Files, PanelLeftClose, Plus, Table2, Trash2 } from "lucide-react";
import { modKey } from "@/components/common";
import { Skeleton } from "@/components/ui/skeleton";
import { PageTree } from "@/features/pages/components/page-tree";
import { TrashPopover } from "@/features/pages/components/trash-popover";
import { useCreatePage, usePages } from "@/features/pages/hooks";
import { SpotifySidebarWidget } from "@/features/spotify/components/spotify-player";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { useUI } from "@/stores/ui";
import { ResizeHandle } from "./resize-handle";
import { Spine } from "./spine";
import { useWorkspaceCtx } from "./workspace-context";

const row = "flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-sidebar-foreground hover:bg-sidebar-accent hover:text-foreground";

/** Your pages, next to the spine. Can be put away with the Pages button. */
function Shelf({ onClose }: { onClose?: () => void }) {
  const { workspace, workspaceId, canEdit } = useWorkspaceCtx();
  const pages = usePages(workspaceId);
  const create = useCreatePage(workspaceId);
  const onNotes = usePathname().startsWith(routes.notes);

  const { favorites, pinned } = useMemo(() => {
    const list = pages.data?.pages ?? [];
    const byId = new Map(list.map((p) => [p.id, p]));
    return {
      favorites: (pages.data?.favoriteIds ?? []).map((id) => byId.get(id)).filter((p) => !!p),
      pinned: list.filter((p) => p.pinned),
    };
  }, [pages.data]);
  const all = pages.data?.pages ?? [];
  const favoriteIds = pages.data?.favoriteIds ?? [];

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col">
      <div className="flex h-14 shrink-0 items-center gap-1 pr-2 pl-3.5">
        <p className="min-w-0 flex-1 truncate text-base font-semibold" title={workspace.name}>
          {workspace.name}
        </p>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Hide pages"
            title={`Hide pages (${modKey()} \\)`}
            className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
          >
            <PanelLeftClose className="size-4" />
          </button>
        )}
      </div>

      {canEdit && (
        <div className="flex gap-1.5 px-2 pb-2">
          <button
            type="button"
            onClick={() => create.mutate({})}
            className="flex h-10 flex-1 items-center gap-2 rounded-xl bg-background px-3 font-medium transition-colors hover:text-brand"
          >
            <Plus className="size-4" /> New page
          </button>
          <button
            type="button"
            aria-label="New database"
            title="New database"
            onClick={() => create.mutate({ kind: "DATABASE", title: "Untitled database" })}
            className="flex size-10 shrink-0 items-center justify-center rounded-xl text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
          >
            <Table2 className="size-4.5" strokeWidth={1.75} />
          </button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4 scrollbar-thin">
        {pages.isPending ? (
          <div className="space-y-3 px-2 pt-3">
            {[70, 55, 80, 45, 60].map((w, i) => (
              <Skeleton key={i} className="h-5" style={{ width: `${w}%` }} />
            ))}
          </div>
        ) : (
          <>
            {favorites.length > 0 && (
              <Section title="Favorites">
                <PageTree pages={all} favoriteIds={favoriteIds} roots={favorites} idPrefix="fav" />
              </Section>
            )}
            {pinned.length > 0 && (
              <Section title="Pinned">
                <PageTree pages={all} favoriteIds={favoriteIds} roots={pinned} idPrefix="pin" />
              </Section>
            )}
            {favorites.length + pinned.length > 0 ? (
              <Section title="Everything">
                <PageTree pages={all} favoriteIds={favoriteIds} />
              </Section>
            ) : (
              <PageTree pages={all} favoriteIds={favoriteIds} />
            )}
            {!all.length && <p className="px-2.5 py-2 text-muted-foreground">Your pages will be listed here.</p>}
          </>
        )}
      </div>

      <SpotifySidebarWidget />
      <div className="flex shrink-0 gap-1 px-2 pb-2.5">
        <Link href={routes.notes} aria-current={onNotes ? "page" : undefined} className={cn(row, onNotes && "bg-sidebar-accent font-medium text-foreground")}>
          <Files className="size-4" strokeWidth={1.75} /> All pages
        </Link>
        <TrashPopover>
          <button type="button" className={cn(row, "w-auto shrink-0 aria-expanded:bg-sidebar-accent")}>
            <Trash2 className="size-4" strokeWidth={1.75} /> Trash
          </button>
        </TrashPopover>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <section className="mt-3 first:mt-1">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground"
      >
        {title}
        <ChevronDown className={cn("size-3.5 transition-transform", !open && "-rotate-90")} />
      </button>
      {open && children}
    </section>
  );
}

/** Navigation on a phone: the spine and the shelf together, over the page. */
export function MobileSidebar({ onNavigate }: { onNavigate: () => void }) {
  return (
    <div className="flex h-full" onClick={(e) => (e.target as HTMLElement).closest("a") && onNavigate()}>
      <Spine shelfOpen />
      <Shelf />
    </div>
  );
}

export function Sidebar() {
  const collapsed = useUI((s) => s.sidebarCollapsed);
  const width = useUI((s) => s.sidebarWidth);
  const setWidth = useUI((s) => s.setSidebarWidth);
  const toggle = useUI((s) => s.toggleSidebar);
  const [resizing, setResizing] = useState(false);

  return (
    <aside aria-label="Sidebar" className="hidden h-full shrink-0 md:flex">
      <Spine shelfOpen={!collapsed} onPages={toggle} />
      <div className={cn("relative overflow-hidden", !resizing && "transition-[width] duration-200 ease-out")} style={{ width: collapsed ? 0 : width }}>
        {/* Hidden from the keyboard and screen readers while it's put away. */}
        <div className="flex h-full" style={{ width }} inert={collapsed}>
          <Shelf onClose={toggle} />
        </div>
        {!collapsed && <ResizeHandle label="Resize the page list" side="right" width={width} onWidth={setWidth} onDragging={setResizing} />}
      </div>
    </aside>
  );
}

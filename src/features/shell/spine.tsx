"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { CalendarDays, CircleCheckBig, Ellipsis, FolderKanban, House, Mail, Network, Notebook, Search, Settings, Table2, type LucideIcon } from "lucide-react";
import { modKey } from "@/components/common";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useGmailStatus, useUnreadCount } from "@/features/gmail/hooks";
import { MusicDisc } from "@/features/spotify/components/spotify-player";
import { WorkspaceSwitcher } from "@/features/workspaces/components/workspace-switcher";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { useUI } from "@/stores/ui";

const item = "group/spine flex w-full flex-col items-center gap-0.5 rounded-xl py-1 text-sidebar-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** An icon and its label. Where you are is marked with a bookmark, like a ribbon in a book. */
function Face({ icon: Icon, label, active, children }: { icon?: LucideIcon; label: string; active?: boolean; children?: ReactNode }) {
  return (
    <>
      <span
        className={cn(
          "relative flex h-9 w-11 items-center justify-center rounded-xl transition-colors",
          active ? "bookmark bg-brand text-brand-foreground" : "group-hover/spine:bg-sidebar-accent group-hover/spine:text-foreground",
        )}
      >
        {Icon && <Icon className="size-5" strokeWidth={1.75} />}
        {children}
      </span>
      <span className={cn("max-w-full truncate text-xs leading-4", active && "font-semibold text-foreground")}>{label}</span>
    </>
  );
}

/** The app's main navigation: always there, always the same few places. */
export function Spine({ shelfOpen, onPages }: { shelfOpen: boolean; onPages?: () => void }) {
  const pathname = usePathname().replace(/(.)\/$/, "$1");
  const setCommandOpen = useUI((s) => s.setCommandOpen);
  const setMobileOpen = useUI((s) => s.setMobileSidebarOpen);
  const panel = useUI((s) => s.panel);
  const togglePanel = useUI((s) => s.togglePanel);
  const gmail = !!useGmailStatus().data?.connected;
  const unread = useUnreadCount(gmail).data ?? 0;
  const at = (...paths: string[]) => paths.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  const link = (href: string, icon: LucideIcon, label: string, active: boolean, name?: string, badge?: ReactNode) => (
    <Link href={href} aria-label={name} aria-current={active ? "page" : undefined} className={item}>
      <Face icon={icon} label={label} active={active}>
        {badge}
      </Face>
    </Link>
  );

  return (
    <div className="flex h-full w-[76px] shrink-0 flex-col items-center px-1.5 py-2">
      <WorkspaceSwitcher />
      <nav aria-label="Main" className="mt-1.5 flex min-h-0 w-full flex-1 flex-col gap-0.5 overflow-y-auto [scrollbar-width:none]">
        <button type="button" title={`Search (${modKey()} K)`} onClick={() => (setMobileOpen(false), setCommandOpen(true))} className={item}>
          <Face icon={Search} label="Search" />
        </button>
        {link(routes.home, House, "Home", pathname === "/")}
        {onPages ? (
          <button type="button" aria-expanded={shelfOpen} title={`${shelfOpen ? "Hide" : "Show"} your pages (${modKey()} \\)`} onClick={onPages} className={item}>
            <Face icon={Notebook} label="Pages" active={at("/page", routes.notes)} />
          </button>
        ) : (
          link(routes.notes, Notebook, "Pages", at("/page", routes.notes))
        )}
        {link(routes.tasks, CircleCheckBig, "Tasks", at(routes.tasks), "My tasks")}
        {link(routes.projects, FolderKanban, "Projects", at(routes.projects, "/project"))}
        {link(routes.calendar, CalendarDays, "Calendar", at(routes.calendar))}
        {/* Mail shows once Gmail is connected (Settings → Integrations). */}
        {gmail &&
          link(
            routes.mail(),
            Mail,
            "Mail",
            at(routes.mail()),
            undefined,
            unread > 0 && (
              <span aria-label={`${unread} unread`} className="absolute -top-0.5 right-0 rounded-full bg-foreground px-1.5 text-[11px] leading-4 font-semibold text-background tabular-nums">
                {unread > 99 ? "99+" : unread}
              </span>
            ),
          )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className={item}>
              <Face icon={Ellipsis} label="More" active={at(routes.databases, routes.graph)} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="start" className="w-48">
            <DropdownMenuItem asChild>
              <Link href={routes.databases} onClick={() => setMobileOpen(false)}>
                <Table2 /> Databases
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href={routes.graph} onClick={() => setMobileOpen(false)}>
                <Network /> Graph view
              </Link>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </nav>
      <div className="w-full space-y-0.5 pt-1">
        <button type="button" aria-pressed={panel === "music"} onClick={() => (setMobileOpen(false), togglePanel("music"))} className={item}>
          <span
            className={cn(
              "flex h-9 w-11 items-center justify-center rounded-xl transition-colors group-hover/spine:bg-sidebar-accent",
              panel === "music" && "bg-sidebar-accent text-foreground",
            )}
          >
            <MusicDisc />
          </span>
          <span className={cn("text-xs leading-4", panel === "music" && "font-semibold text-foreground")}>Music</span>
        </button>
        {link(routes.settings(), Settings, "Settings", at(routes.settings()))}
      </div>
    </div>
  );
}

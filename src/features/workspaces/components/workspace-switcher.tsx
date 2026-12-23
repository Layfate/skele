"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, DatabaseBackup, Plus, Settings, Upload } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { IconTile } from "@/components/common";
import { routes } from "@/lib/routes";
import { pickFile } from "@/features/editor/extensions/skele-storage";
import { useWorkspaceCtx } from "@/features/shell/workspace-context";
import { useImportWorkspace, useOpenWorkspace, useWorkspaces } from "../hooks";
import { CreateWorkspaceDialog } from "./create-workspace-dialog";

export function WorkspaceSwitcher() {
  const router = useRouter();
  const { workspace, workspaceId } = useWorkspaceCtx();
  const { data: workspaces } = useWorkspaces();
  const open = useOpenWorkspace();
  const importWs = useImportWorkspace();
  const [createOpen, setCreateOpen] = useState(false);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`Workspace: ${workspace.name}`}
            title={workspace.name}
            className="flex size-12 shrink-0 items-center justify-center rounded-2xl hover:bg-sidebar-accent aria-expanded:bg-sidebar-accent"
          >
            <IconTile icon={workspace.icon} name={workspace.name} color={workspace.color} className="size-9 rounded-xl text-lg" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="start" className="w-64">
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Workspaces on this device</DropdownMenuLabel>
          {workspaces?.map((ws) => (
            <DropdownMenuItem
              key={ws.id}
              onSelect={() => ws.id !== workspaceId && open.mutate(ws.id, { onSuccess: () => router.push(routes.home) })}
            >
              <IconTile icon={ws.icon} name={ws.name} color={ws.color} className="size-5 text-[11px]" />
              <span className="truncate">{ws.name}</span>
              {ws.id === workspaceId && <Check className="ml-auto" />}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setCreateOpen(true)}>
            <Plus />
            New workspace
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={async () => {
              const file = await pickFile(".skele,.json,application/zip,application/json");
              if (file) importWs.mutate(file, { onSuccess: () => router.push(routes.home) });
            }}
          >
            <Upload />
            Import workspace…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link href={routes.settings("workspace")}>
              <Settings />
              Workspace settings
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={routes.settings("backup")}>
              <DatabaseBackup />
              Back up &amp; restore
            </Link>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <CreateWorkspaceDialog open={createOpen} onOpenChange={setCreateOpen} />
    </>
  );
}

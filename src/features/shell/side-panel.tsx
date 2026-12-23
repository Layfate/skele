"use client";

import { MessageCircle, Music, X } from "lucide-react";
import { ChatPanel } from "@/features/chat/components/chat-panel";
import { MusicPanel } from "@/features/spotify/components/music-panel";
import { cn } from "@/lib/utils";
import { useUI, type Panel } from "@/stores/ui";
import { ResizeHandle } from "./resize-handle";

const TABS = [
  { id: "chat", label: "Chat", icon: MessageCircle },
  { id: "music", label: "Music", icon: Music },
] as const satisfies { id: Panel; label: string; icon: typeof Music }[];

export function PanelContent({ panel }: { panel: Panel }) {
  const setPanel = useUI((s) => s.setPanel);
  return (
    <div className="flex h-full min-w-0 flex-col">
      <div className="flex h-13 shrink-0 items-center gap-1 px-2.5">
        <div role="tablist" aria-label="Side panel" className="flex gap-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={panel === t.id}
              onClick={() => setPanel(t.id)}
              className={cn(
                "flex h-9 items-center gap-2 rounded-xl px-3 text-muted-foreground hover:text-foreground",
                panel === t.id && "bg-muted font-semibold text-foreground",
              )}
            >
              <t.icon className="size-4" strokeWidth={1.75} /> {t.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-label="Close panel"
          title="Close"
          onClick={() => setPanel(null)}
          className="ml-auto flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="size-4" />
        </button>
      </div>
      <div role="tabpanel" aria-label={panel === "chat" ? "Chat" : "Music"} className="flex min-h-0 flex-1 flex-col">
        {panel === "chat" ? <ChatPanel /> : <MusicPanel />}
      </div>
    </div>
  );
}

/** The right-hand sheet: chat or music, beside whatever you're working on. */
export function SidePanel() {
  const panel = useUI((s) => s.panel);
  const width = useUI((s) => s.panelWidth);
  const setWidth = useUI((s) => s.setPanelWidth);
  if (!panel) return null;
  return (
    <aside aria-label={panel === "chat" ? "Chat" : "Music"} className="relative my-2 mr-2 hidden shrink-0 md:block" style={{ width }}>
      <ResizeHandle label="Resize the panel" side="left" width={width} onWidth={setWidth} />
      <div className="h-full overflow-hidden rounded-2xl bg-background">
        <PanelContent panel={panel} />
      </div>
    </aside>
  );
}

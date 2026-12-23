"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, SquarePen, Trash2 } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { usePages } from "@/features/pages/hooks";
import { useOpenPageId } from "@/features/pages/use-open-page";
import { useWorkspaceCtx } from "@/features/shell/workspace-context";
import { useChat, useChats, useChooseModel, useDeleteChat, useTarget } from "../hooks";
import { retryReply, sendMessage, stopReply, useChatSession } from "../session";
import { pickModel } from "../providers";
import { Composer, type SharedPage } from "./composer";
import { ProviderList } from "./connect";
import { Message } from "./message";
import { ModelPicker } from "./model-picker";

/** The page open beside the chat, if any. */
function useOpenPage(): SharedPage | null {
  const { workspaceId } = useWorkspaceCtx();
  const id = useOpenPageId();
  const pages = usePages(workspaceId).data?.pages;
  const page = pages?.find((p) => p.id === id);
  return page ? { id: page.id, title: page.title || "Untitled" } : null;
}

export function ChatPanel() {
  const { workspaceId } = useWorkspaceCtx();
  const qc = useQueryClient();
  const target = useTarget();
  const choose = useChooseModel();
  const chatId = useChatSession((s) => s.open[workspaceId]);
  const setOpen = useChatSession((s) => s.setOpen);
  const live = useChatSession((s) => (chatId ? s.live[chatId] : undefined));
  const chat = useChat(chatId).data;
  const [connecting, setConnecting] = useState(false);

  // The open page is shared with a new chat by default. Later messages share only what's added.
  const openPage = useOpenPage();
  const [picked, setPicked] = useState<{ for: string; pages: SharedPage[] } | null>(null);
  const scope = `${chatId ?? "new"}:${openPage?.id ?? ""}`;
  const alreadyShared = !!openPage && !!chat?.messages.some((m) => m.pages?.some((p) => p.id === openPage.id));
  const pages = picked?.for === scope ? picked.pages : openPage && !alreadyShared ? [openPage] : [];

  const send = (text: string) => {
    if (!target.provider) return;
    setPicked(null);
    void sendMessage(qc, { workspaceId, chatId, text, pages, provider: target.provider, model: target.model });
  };

  const messages = chat?.messages ?? [];
  const list = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  // Follows the reply as it's written, unless the reader has scrolled up.
  useEffect(() => {
    if (following.current) list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [messages.length, live?.text, live?.thinking]);
  useEffect(() => {
    following.current = true;
  }, [chatId]);

  const setup = connecting || (!target.provider && !target.checking);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-1 px-3">
        {connecting && target.provider ? (
          <Button variant="ghost" size="sm" onClick={() => setConnecting(false)}>
            <ArrowLeft /> Back to chat
          </Button>
        ) : (
          <History current={chat?.title} chatId={chatId} />
        )}
        {chatId && !connecting && (
          <Button variant="ghost" size="icon-sm" className="ml-auto" aria-label="New chat" title="New chat" onClick={() => setOpen(workspaceId, undefined)}>
            <SquarePen />
          </Button>
        )}
      </div>

      {setup ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 scrollbar-thin">
          <h2 className="px-3 pt-2 text-lg font-semibold">Who do you want to chat with?</h2>
          <p className="px-3 pt-1 pb-4 text-muted-foreground">Connect one or several, and switch between them in any chat.</p>
          <ProviderList
            onReady={(id) => {
              choose(id, pickModel(id, target.connections[id].data?.models ?? []));
              setConnecting(false);
            }}
          />
        </div>
      ) : (
        <>
          <div
            ref={list}
            onScroll={(e) => {
              const el = e.currentTarget;
              following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
            }}
            className="min-h-0 flex-1 overflow-y-auto px-4 scrollbar-thin"
          >
            {target.checking && !target.provider ? (
              <Skeleton className="mt-4 h-24" aria-label="Looking for connected assistants" />
            ) : messages.length || live ? (
              <ol aria-label="Messages" className="space-y-5 pt-2 pb-6">
                {messages.map((m, i) => (
                  <Message
                    key={m.id}
                    message={m}
                    chatTitle={chat?.title ?? ""}
                    onRetry={
                      m.role === "assistant" && i === messages.length - 1 && !live && target.provider
                        ? () => void retryReply(qc, chatId!, { provider: target.provider!, model: target.model })
                        : undefined
                    }
                  />
                ))}
                {live && <Message message={live} chatTitle={chat?.title ?? ""} writing />}
              </ol>
            ) : (
              <Start page={pages[0]} onPick={send} />
            )}
          </div>
          <div className="shrink-0 px-3 pb-3">
            <Composer
              key={chatId ?? "new"}
              pages={pages}
              onPages={(next) => setPicked({ for: scope, pages: next })}
              onSend={send}
              onStop={live && chatId ? () => stopReply(chatId) : undefined}
              disabled={!target.provider || !target.model}
              picker={<ModelPicker target={target} onConnect={() => setConnecting(true)} />}
            />
          </div>
        </>
      )}
    </div>
  );
}

function Start({ page, onPick }: { page?: SharedPage; onPick: (text: string) => void }) {
  if (!page) {
    return (
      <div className="flex h-full flex-col justify-end pb-6">
        <p className="text-lg font-semibold">What&apos;s on your mind?</p>
        <p className="mt-1 text-muted-foreground">Open a page and it&apos;s shared here, so you can ask about it. Replies can be saved as pages.</p>
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col justify-end pb-6">
      <p className="text-lg font-semibold">Ask about “{page.title}”</p>
      <div className="mt-3 flex flex-col items-start gap-1.5">
        {["Summarize this page", "List the action items", "Suggest what's missing"].map((s) => (
          <button key={s} type="button" onClick={() => onPick(s)} className="rounded-full bg-muted px-3.5 py-1.5 text-left hover:bg-accent">
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}

function History({ current, chatId }: { current?: string; chatId?: string }) {
  const { workspaceId } = useWorkspaceCtx();
  const chats = useChats(workspaceId).data ?? [];
  const setOpen = useChatSession((s) => s.setOpen);
  const remove = useDeleteChat(workspaceId);
  if (!chats.length) return <span className="px-2 text-muted-foreground">New chat</span>;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label="Chats" className="flex h-8 min-w-0 items-center gap-1.5 rounded-lg px-2 hover:bg-accent aria-expanded:bg-accent">
          <span className="truncate">{current ?? "New chat"}</span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 w-72">
        {chats.map((c) => (
          <DropdownMenuItem key={c.id} onSelect={() => setOpen(workspaceId, c.id)} className={c.id === chatId ? "font-medium" : undefined}>
            <span className="min-w-0 flex-1 truncate">{c.title}</span>
            <button
              type="button"
              aria-label={`Delete ${c.title}`}
              onClick={(e) => {
                e.stopPropagation();
                remove.mutate(c.id);
              }}
              className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-background hover:text-destructive"
            >
              <Trash2 className="size-3.5" />
            </button>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

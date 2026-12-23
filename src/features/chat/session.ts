"use client";

// The open chat and any replies being written. Lives outside the panel, so closing it (or
// opening another page) doesn't interrupt a reply.

import type { QueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { newId, now } from "@/data/common";
import { buildMessages, systemPrompt } from "./context";
import { reply } from "./providers";
import { getChat, getChatSettings, saveChat } from "./store";
import type { Chat, ChatMessage, ProviderId } from "./types";

export const chatKeys = {
  settings: ["chat", "settings"] as const,
  list: (ws: string) => ["chat", "list", ws] as const,
  one: (id: string) => ["chat", "one", id] as const,
  connection: (id: ProviderId) => ["chat", "connection", id] as const,
};

type SessionState = {
  /** The chat shown for each workspace; none means a new chat. */
  open: Record<string, string | undefined>;
  /** Replies being written, by chat id. */
  live: Record<string, ChatMessage | undefined>;
  setOpen: (ws: string, id: string | undefined) => void;
};

export const useChatSession = create<SessionState>()((set) => ({
  open: {},
  live: {},
  setOpen: (ws, id) => set((s) => ({ open: { ...s.open, [ws]: id } })),
}));

const setLive = (id: string, m: ChatMessage | undefined) => useChatSession.setState((s) => ({ live: { ...s.live, [id]: m } }));
const stops = new Map<string, AbortController>();

export const stopReply = (chatId: string) => stops.get(chatId)?.abort();

const titleFrom = (text: string) => {
  const line = text.trim().split("\n")[0];
  return line.length > 60 ? `${line.slice(0, 57).trimEnd()}…` : line;
};

type Target = { provider: ProviderId; model: string };

export async function sendMessage(
  qc: QueryClient,
  input: { workspaceId: string; chatId?: string; text: string; pages: { id: string; title: string }[] } & Target,
) {
  const before = input.chatId ? await getChat(input.chatId) : null;
  const message: ChatMessage = { id: newId(), role: "user", text: input.text.trim(), pages: input.pages.length ? input.pages : undefined };
  const chat: Chat = {
    id: before?.id ?? newId(),
    workspaceId: input.workspaceId,
    title: before?.title ?? titleFrom(input.text),
    updatedAt: now(),
    messages: [...(before?.messages ?? []), message],
  };
  await store(qc, chat);
  useChatSession.getState().setOpen(input.workspaceId, chat.id);
  await writeReply(qc, chat, input);
}

/** Replaces the last reply with a new one (or answers a message whose reply failed). */
export async function retryReply(qc: QueryClient, chatId: string, target: Target) {
  const chat = await getChat(chatId);
  if (!chat) return;
  const lastUser = chat.messages.findLastIndex((m) => m.role === "user");
  if (lastUser < 0) return;
  await writeReply(qc, { ...chat, messages: chat.messages.slice(0, lastUser + 1) }, target);
}

async function store(qc: QueryClient, chat: Chat) {
  await saveChat(chat);
  qc.setQueryData(chatKeys.one(chat.id), chat);
  qc.invalidateQueries({ queryKey: chatKeys.list(chat.workspaceId) });
}

async function writeReply(qc: QueryClient, chat: Chat, { provider, model }: Target) {
  if (stops.has(chat.id)) return;
  const controller = new AbortController();
  stops.set(chat.id, controller);
  let answer: ChatMessage = { id: newId(), role: "assistant", text: "", provider, model };
  const update = (patch: Partial<ChatMessage>) => {
    answer = { ...answer, ...patch };
    setLive(chat.id, answer);
  };
  update({});
  qc.setQueryData(chatKeys.one(chat.id), chat);
  try {
    await reply(provider, await getChatSettings(), {
      model,
      system: systemPrompt(),
      messages: await buildMessages(chat.workspaceId, chat.messages),
      signal: controller.signal,
      on: { text: (text) => update({ text }), thinking: (thinking) => update({ thinking }) },
    });
    if (!answer.text && !controller.signal.aborted) update({ error: "The reply came back empty. Try again." });
  } catch (e) {
    // A stopped reply is not an error, whatever the connection threw while closing.
    if (!controller.signal.aborted) update({ error: e instanceof Error ? e.message : String(e) });
  }
  if (controller.signal.aborted) update({ stopped: true });
  stops.delete(chat.id);
  // The chat may have been deleted while the reply was being written.
  if (await getChat(chat.id)) await store(qc, { ...chat, updatedAt: now(), messages: [...chat.messages, answer] });
  setLive(chat.id, undefined);
}

// Chats and chat settings live in the app registry, next to integration tokens: on this device
// only, and never part of a workspace backup or export.

import { appMeta } from "@/data/registry";
import type { Chat, ChatSettings, ChatSummary } from "./types";

const SETTINGS = "chat:settings";
const listKey = (ws: string) => `chat:list:${ws}`;
const chatKey = (id: string) => `chat:thread:${id}`;

const EMPTY: ChatSettings = { provider: null, models: {}, keys: {} };

export async function getChatSettings(): Promise<ChatSettings> {
  return { ...EMPTY, ...(await appMeta.get<Partial<ChatSettings>>(SETTINGS)) };
}

export async function updateChatSettings(change: (s: ChatSettings) => ChatSettings): Promise<ChatSettings> {
  const next = change(await getChatSettings());
  await appMeta.set(SETTINGS, next);
  return next;
}

export const listChats = async (ws: string) => (await appMeta.get<ChatSummary[]>(listKey(ws))) ?? [];
export const getChat = async (id: string) => (await appMeta.get<Chat>(chatKey(id))) ?? null;

export async function saveChat(chat: Chat) {
  await appMeta.set(chatKey(chat.id), chat);
  const rest = (await listChats(chat.workspaceId)).filter((c) => c.id !== chat.id);
  await appMeta.set(listKey(chat.workspaceId), [{ id: chat.id, title: chat.title, updatedAt: chat.updatedAt }, ...rest]);
}

/** Deletes a chat and returns it, so the deletion can be undone. */
export async function deleteChat(ws: string, id: string): Promise<Chat | null> {
  const chat = await getChat(id);
  await appMeta.delete(chatKey(id));
  await appMeta.set(listKey(ws), (await listChats(ws)).filter((c) => c.id !== id));
  return chat;
}

/** Removes a deleted workspace's chats: they can quote its pages. */
export async function deleteWorkspaceChats(ws: string) {
  for (const c of await listChats(ws)) await appMeta.delete(chatKey(c.id));
  await appMeta.delete(listKey(ws));
}

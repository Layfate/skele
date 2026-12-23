"use client";

import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { checkKey, connect, pickModel, PROVIDER_IDS, PROVIDERS, type KeyProvider } from "./providers";
import { chatKeys, stopReply, useChatSession } from "./session";
import { deleteChat, getChat, getChatSettings, listChats, saveChat, updateChatSettings } from "./store";
import type { ChatSettings, ProviderId } from "./types";

export function useChatSettings() {
  return useQuery({ queryKey: chatKeys.settings, queryFn: getChatSettings, staleTime: Infinity });
}

export function useSaveChatSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (change: (s: ChatSettings) => ChatSettings) => updateChatSettings(change),
    onSuccess: (s) => qc.setQueryData(chatKeys.settings, s),
    onError: (e) => toast.error(e.message),
  });
}

/** Whether each provider can be used right now, and its models. */
export function useConnections() {
  const results = useQueries({
    queries: PROVIDER_IDS.map((id) => ({
      queryKey: chatKeys.connection(id),
      queryFn: async () => connect(id, await getChatSettings()),
      staleTime: 10 * 60_000,
      retry: false,
    })),
  });
  return Object.fromEntries(PROVIDER_IDS.map((id, i) => [id, results[i]])) as Record<ProviderId, (typeof results)[number]>;
}

/** The provider and model new messages go to: the last one used, else the first that's ready. */
export function useTarget() {
  const settings = useChatSettings().data;
  const connections = useConnections();
  const saved = settings?.provider;
  const ready = PROVIDER_IDS.filter((id) => connections[id].data?.ready);
  const checking = PROVIDER_IDS.some((id) => connections[id].isPending);
  // Wait for the saved provider's own check instead of briefly showing another one.
  const provider = saved && (ready.includes(saved) || connections[saved].isPending) ? saved : checking && saved ? null : (ready[0] ?? null);
  const models = provider ? (connections[provider].data?.models ?? []) : [];
  const model = provider ? pickModel(provider, models, settings?.models[provider]) : "";
  return { provider, model, label: models.find((m) => m.id === model)?.label ?? "", ready, checking, connections };
}

export function useChooseModel() {
  const save = useSaveChatSettings();
  return (provider: ProviderId, model: string) => save.mutate((s) => ({ ...s, provider, models: { ...s.models, [provider]: model } }));
}

/** Checks an API key by using it once, then saves it and switches to that provider. */
export function useConnectKey(id: KeyProvider) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (raw: string) => {
      const key = raw.trim();
      await checkKey(id, key);
      return updateChatSettings((s) => ({ ...s, provider: id, keys: { ...s.keys, [id]: key } }));
    },
    onSuccess: (s) => {
      qc.setQueryData(chatKeys.settings, s);
      qc.invalidateQueries({ queryKey: chatKeys.connection(id) });
      toast.success(`${PROVIDERS[id].name} connected`);
    },
  });
}

export function useDisconnectKey(id: KeyProvider) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => updateChatSettings((s) => ({ ...s, keys: { ...s.keys, [id]: undefined } })),
    onSuccess: (s) => {
      qc.setQueryData(chatKeys.settings, s);
      qc.invalidateQueries({ queryKey: chatKeys.connection(id) });
      toast.success(`${PROVIDERS[id].name} key removed`);
    },
  });
}

export const useChats = (ws: string) => useQuery({ queryKey: chatKeys.list(ws), queryFn: () => listChats(ws) });

export const useChat = (id: string | undefined) =>
  useQuery({ queryKey: chatKeys.one(id ?? ""), queryFn: () => getChat(id!), enabled: !!id, staleTime: Infinity });

export function useDeleteChat(ws: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      stopReply(id);
      return { id, chat: await deleteChat(ws, id) };
    },
    onSuccess: ({ id, chat }) => {
      const { open, setOpen } = useChatSession.getState();
      if (open[ws] === id) setOpen(ws, undefined);
      qc.removeQueries({ queryKey: chatKeys.one(id) });
      qc.invalidateQueries({ queryKey: chatKeys.list(ws) });
      const undo = async () => {
        await saveChat(chat!);
        qc.invalidateQueries({ queryKey: chatKeys.list(ws) });
      };
      toast.success("Chat deleted", chat ? { action: { label: "Undo", onClick: () => void undo() } } : undefined);
    },
  });
}

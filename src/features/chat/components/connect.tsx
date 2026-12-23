"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Check, ChevronDown, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isDesktop } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import { useChatSettings, useConnections, useConnectKey, useDisconnectKey, useSaveChatSettings } from "../hooks";
import { PROVIDER_IDS, PROVIDERS, type KeyProvider } from "../providers";
import { OLLAMA_URL } from "../providers/ollama";
import { chatKeys } from "../session";
import type { ProviderId } from "../types";
import { ProviderMark } from "./provider-mark";

const usesKey = (id: ProviderId): id is KeyProvider => id === "claude" || id === "openrouter" || id === "grok";

const INSTALL: Partial<Record<ProviderId, { label: string; url: string }>> = {
  claude: { label: "Get Claude Code", url: "https://claude.com/claude-code" },
  codex: { label: "Get Codex", url: "https://developers.openai.com/codex/cli" },
  ollama: { label: "Get Ollama", url: "https://ollama.com/download" },
};

const link = "inline-flex items-center gap-1 text-foreground underline underline-offset-2";

/** Every provider, each with what it needs to connect. Used in the chat panel and in Settings. */
export function ProviderList({ initial, onReady }: { initial?: ProviderId; onReady?: (id: ProviderId) => void }) {
  const connections = useConnections();
  const [open, setOpen] = useState<ProviderId | null>(initial ?? null);
  return (
    <ul className="space-y-1.5">
      {PROVIDER_IDS.map((id) => {
        const { data, isPending } = connections[id];
        const expanded = open === id;
        return (
          <li key={id} className={cn("rounded-xl transition-colors", expanded ? "bg-muted" : "hover:bg-muted/60")}>
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => (data?.ready && onReady ? onReady(id) : setOpen(expanded ? null : id))}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left"
            >
              <ProviderMark id={id} className="size-5" />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{PROVIDERS[id].name}</span>
                <span className="block truncate text-xs text-muted-foreground">{PROVIDERS[id].tagline}</span>
              </span>
              {isPending ? (
                <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Checking" />
              ) : data?.ready ? (
                <span className="flex items-center gap-1 text-xs font-medium text-brand">
                  <Check className="size-3.5" /> Ready
                </span>
              ) : (
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  Connect <ChevronDown className={cn("size-3.5 transition-transform", expanded && "rotate-180")} />
                </span>
              )}
            </button>
            {expanded && (
              <div className="px-3 pb-3 pl-11 text-sm">
                <Details id={id} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Details({ id }: { id: ProviderId }) {
  const qc = useQueryClient();
  const settings = useChatSettings().data;
  const { data, isFetching } = useConnections()[id];
  const hasKey = usesKey(id) && !!settings?.keys[id];
  const again = () => qc.invalidateQueries({ queryKey: chatKeys.connection(id) });
  const install = INSTALL[id];
  const app = id === "claude" ? "Claude Code" : id === "codex" ? "Codex" : null;

  return (
    <div className="space-y-3">
      {data?.problem && (
        <p role="status" className="text-muted-foreground">
          <Commands text={data.problem} />
        </p>
      )}
      {data?.ready && app && !hasKey && <p className="text-muted-foreground">Using {app} on this computer, with the account it&apos;s signed in to.</p>}
      {id === "claude" && !data?.ready && !data?.problem && isDesktop() && (
        <p className="text-muted-foreground">With Claude Code installed and signed in, there&apos;s nothing to set up. Or use an API key.</p>
      )}

      {usesKey(id) && (hasKey ? <RemoveKey id={id} /> : !(data?.ready && id === "claude") && <KeyForm id={id} />)}
      {id === "ollama" && <OllamaAddress />}

      {!data?.ready && (install || hasKey) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {(id !== "claude" || isDesktop()) && (id !== "codex" || isDesktop() || !data?.problem) && install && (
            <a href={install.url} target="_blank" rel="noopener noreferrer" className={link}>
              {install.label} <ExternalLink className="size-3" />
            </a>
          )}
          <button type="button" onClick={again} disabled={isFetching} className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground">
            <RefreshCw className={cn("size-3.5", isFetching && "animate-spin")} /> Check again
          </button>
        </div>
      )}
    </div>
  );
}

/** Shows `commands` in a message as code. */
function Commands({ text }: { text: string }) {
  return text.split("`").map((part, i) =>
    i % 2 ? (
      <code key={i} className="rounded bg-background px-1 py-0.5 font-mono text-[0.88em] text-foreground select-all">
        {part}
      </code>
    ) : (
      part
    ),
  );
}

function KeyForm({ id }: { id: KeyProvider }) {
  const connect = useConnectKey(id);
  const [key, setKey] = useState("");
  const p = PROVIDERS[id];
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (key.trim()) connect.mutate(key);
      }}
    >
      <div className="flex gap-2">
        <Input
          type="password"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder={p.keyHint}
          aria-label={`${p.name} API key`}
          autoComplete="off"
          spellCheck={false}
          className="bg-background"
        />
        <Button type="submit" disabled={!key.trim() || connect.isPending}>
          {connect.isPending && <Loader2 className="animate-spin" />} Connect
        </Button>
      </div>
      {connect.error && (
        <p role="alert" className="text-destructive">
          {connect.error.message}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        <a href={p.keyUrl} target="_blank" rel="noopener noreferrer" className={link}>
          Get a key <ExternalLink className="size-3" />
        </a>{" "}
        It stays on this device and is never in your backups.
      </p>
    </form>
  );
}

function RemoveKey({ id }: { id: KeyProvider }) {
  const remove = useDisconnectKey(id);
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-muted-foreground">Using your API key.</span>
      <Button variant="outline" size="sm" onClick={() => remove.mutate()}>
        Remove key
      </Button>
    </div>
  );
}

function OllamaAddress() {
  const qc = useQueryClient();
  const saved = useChatSettings().data?.ollamaUrl ?? "";
  const save = useSaveChatSettings();
  const [url, setUrl] = useState<string | null>(null);
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate((s) => ({ ...s, ollamaUrl: url?.trim() || undefined }), {
          onSuccess: () => {
            setUrl(null);
            qc.invalidateQueries({ queryKey: chatKeys.connection("ollama") });
          },
        });
      }}
    >
      <Input
        value={url ?? saved}
        onChange={(e) => setUrl(e.target.value)}
        placeholder={OLLAMA_URL}
        aria-label="Ollama address"
        spellCheck={false}
        className="bg-background"
      />
      <Button type="submit" variant="outline" disabled={url === null}>
        Save
      </Button>
    </form>
  );
}

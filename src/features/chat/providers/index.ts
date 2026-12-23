import { isDesktop } from "@/lib/desktop";
import type { ChatSettings, Model, ProviderId, ReplyRequest } from "../types";
import { claudeApiModels, claudeApiReply } from "./claude-api";
import { cliReply, cliStatus, codexModels } from "./cli";
import { ollamaModels, ollamaReply } from "./ollama";
import { chatCompletions, request } from "./sse";

const OPENROUTER = "https://openrouter.ai/api/v1";
const XAI = "https://api.x.ai/v1";

export type KeyProvider = "claude" | "openrouter" | "grok";

export const PROVIDERS: Record<ProviderId, { name: string; tagline: string; keyUrl?: string; keyHint?: string }> = {
  claude: { name: "Claude", tagline: "Your Claude plan, or an API key", keyUrl: "https://platform.claude.com/settings/keys", keyHint: "sk-ant-…" },
  codex: { name: "Codex", tagline: "Your ChatGPT plan" },
  openrouter: { name: "OpenRouter", tagline: "Hundreds of models, one key", keyUrl: "https://openrouter.ai/settings/keys", keyHint: "sk-or-…" },
  ollama: { name: "Ollama", tagline: "Private models on this computer" },
  grok: { name: "Grok", tagline: "xAI's models", keyUrl: "https://console.x.ai", keyHint: "xai-…" },
};

export const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];

/** Claude Code picks the newest model of each family itself. */
const CLAUDE_CODE_MODELS: Model[] = [
  { id: "opus", label: "Opus" },
  { id: "sonnet", label: "Sonnet" },
  { id: "haiku", label: "Haiku" },
];

export type Connection = {
  ready: boolean;
  models: Model[];
  /** Why it isn't ready, as a next step the user can take. */
  problem?: string;
  /** Claude only: how it's connected. */
  via?: "app" | "key";
};

const sorted = (models: Model[]) => [...models].sort((a, b) => a.label.localeCompare(b.label));

/** Text models only; the list also has image, video and voice models. */
export const isGrokChatModel = (id: string) => !/image|imagine|video|embed|voice|tts|stt|audio/i.test(id);

async function keyModels(id: KeyProvider, key: string): Promise<Model[]> {
  if (id === "claude") return claudeApiModels(key);
  if (id === "grok") {
    const res = await request(`${XAI}/models`, { headers: { Authorization: `Bearer ${key}` } }, "Grok");
    const { data } = (await res.json()) as { data: { id: string; created?: number }[] };
    return data
      .filter((m) => isGrokChatModel(m.id))
      .sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
      .map((m) => ({ id: m.id, label: m.id }));
  }
  // OpenRouter's model list is public, so the key is checked separately.
  const [res] = await Promise.all([
    request(`${OPENROUTER}/models`, {}, "OpenRouter"),
    request(`${OPENROUTER}/key`, { headers: { Authorization: `Bearer ${key}` } }, "OpenRouter"),
  ]);
  const { data } = (await res.json()) as { data: { id: string; name: string }[] };
  return sorted(data.map((m) => ({ id: m.id, label: m.name })));
}

/** Checks a key by using it; throws a readable reason when it doesn't work. */
export const checkKey = (id: KeyProvider, key: string) => keyModels(id, key);

export async function connect(id: ProviderId, settings: ChatSettings): Promise<Connection> {
  const no = (problem?: string): Connection => ({ ready: false, models: [], problem });
  try {
    switch (id) {
      case "claude": {
        if (settings.keys.claude) return { ready: true, via: "key", models: await claudeApiModels(settings.keys.claude) };
        if (!isDesktop()) return no();
        const s = await cliStatus("claude");
        if (s.signedIn) return { ready: true, via: "app", models: CLAUDE_CODE_MODELS };
        return no(s.installed ? "Claude Code is installed but signed out. Run `claude` in a terminal and sign in." : undefined);
      }
      case "codex": {
        if (!isDesktop()) return no("Codex works in the Skele desktop app.");
        const s = await cliStatus("codex");
        if (s.signedIn) return { ready: true, models: await codexModels() };
        return no(s.installed ? "Codex is installed but signed out. Run `codex login` in a terminal." : "Install Codex, then sign in with `codex login`.");
      }
      case "ollama": {
        const names = await ollamaModels(settings.ollamaUrl);
        if (!names.length) return no("Ollama is running but has no models yet. Run `ollama pull llama3.2` in a terminal.");
        return { ready: true, models: names.map((n) => ({ id: n, label: n.replace(/:latest$/, "") })) };
      }
      case "openrouter":
      case "grok": {
        const key = settings.keys[id];
        return key ? { ready: true, models: await keyModels(id, key) } : no();
      }
    }
  } catch (e) {
    return no(e instanceof Error ? e.message : String(e));
  }
}

/** The model to use: the last one picked if it still exists, else a sensible first choice. */
export function pickModel(id: ProviderId, models: Model[], saved?: string): string {
  if (saved && models.some((m) => m.id === saved)) return saved;
  const prefer: Partial<Record<ProviderId, RegExp>> = { claude: /opus/, openrouter: /^openrouter\/auto$/, grok: /^grok-\d/ };
  const wanted = prefer[id];
  return (wanted && models.find((m) => wanted.test(m.id))?.id) || models[0]?.id || "";
}

export async function reply(id: ProviderId, settings: ChatSettings, req: ReplyRequest): Promise<void> {
  const key = (k: KeyProvider) => {
    const v = settings.keys[k];
    if (!v) throw new Error(`Connect ${PROVIDERS[k].name} first.`);
    return v;
  };
  switch (id) {
    case "claude":
      return settings.keys.claude ? claudeApiReply(settings.keys.claude, req) : cliReply("claude", req);
    case "codex":
      return cliReply("codex", req);
    case "ollama":
      return ollamaReply(settings.ollamaUrl, req);
    case "openrouter":
      return chatCompletions("OpenRouter", OPENROUTER, key("openrouter"), req);
    case "grok":
      return chatCompletions("Grok", XAI, key("grok"), req);
  }
}

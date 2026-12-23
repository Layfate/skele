export type ProviderId = "claude" | "codex" | "openrouter" | "ollama" | "grok";

export type Model = { id: string; label: string };

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  /** The model's reasoning summary, when it shares one. */
  thinking?: string;
  /** Pages sent along with a user message. */
  pages?: { id: string; title: string }[];
  provider?: ProviderId;
  model?: string;
  error?: string;
  stopped?: boolean;
};

export type Chat = {
  id: string;
  workspaceId: string;
  title: string;
  updatedAt: string;
  messages: ChatMessage[];
};

export type ChatSummary = Pick<Chat, "id" | "title" | "updatedAt">;

export type ChatSettings = {
  provider: ProviderId | null;
  /** The model last used with each provider. */
  models: Partial<Record<ProviderId, string>>;
  keys: { claude?: string; openrouter?: string; grok?: string };
  ollamaUrl?: string;
};

/** What a provider sends back while it writes. Each call carries the full text so far. */
export type ReplyHandlers = { text: (full: string) => void; thinking: (full: string) => void };

export type ReplyRequest = {
  model: string;
  system: string;
  messages: { role: "user" | "assistant"; content: string }[];
  signal: AbortSignal;
  on: ReplyHandlers;
};

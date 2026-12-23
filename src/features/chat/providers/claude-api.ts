// Claude with the user's own API key. The request goes straight from this device to
// api.anthropic.com; Skele has no server in between.

import Anthropic from "@anthropic-ai/sdk";
import type { Model, ReplyRequest } from "../types";

// The key is the user's own, typed on their own device, so it isn't exposed to anyone else.
const client = (apiKey: string) => new Anthropic({ apiKey, dangerouslyAllowBrowser: true });

function explain(e: unknown): Error {
  if (e instanceof Anthropic.AuthenticationError) return new Error("Claude didn't accept your API key. Check it and connect again.");
  if (e instanceof Anthropic.RateLimitError) return new Error("Claude is limiting requests right now. Wait a moment, then try again.");
  if (e instanceof Anthropic.APIConnectionError) return new Error("Couldn't reach Claude. Check your internet connection.");
  if (e instanceof Anthropic.APIError) {
    const body = e.error as { error?: { message?: string } } | undefined;
    return new Error(`Claude: ${body?.error?.message ?? e.message}`);
  }
  return e instanceof Error ? e : new Error(String(e));
}

/** Models that can think, by id; learned from the model list. */
const adaptive = new Set<string>();

export async function claudeApiModels(key: string): Promise<Model[]> {
  try {
    const models: Model[] = [];
    for await (const m of client(key).models.list({ limit: 100 })) {
      models.push({ id: m.id, label: m.display_name });
      if (m.capabilities?.thinking.types.adaptive.supported) adaptive.add(m.id);
    }
    return models;
  } catch (e) {
    throw explain(e);
  }
}

export async function claudeApiReply(key: string, req: ReplyRequest) {
  let thinking = "";
  try {
    const stream = client(key).messages.stream(
      {
        model: req.model,
        max_tokens: 64_000,
        system: req.system,
        messages: req.messages,
        // Without a summary the reply would look stuck while the model thinks.
        ...(adaptive.has(req.model) ? { thinking: { type: "adaptive" as const, display: "summarized" as const } } : {}),
      },
      { signal: req.signal },
    );
    stream.on("text", (_delta, full) => req.on.text(full));
    stream.on("thinking", (delta) => req.on.thinking((thinking += delta)));
    const done = await stream.finalMessage();
    if (done.stop_reason === "refusal") throw new Error("Claude declined to answer this. Try rephrasing it, or pick another model.");
  } catch (e) {
    if (req.signal.aborted) return;
    throw explain(e);
  }
}

// Models on this computer. The desktop app talks to Ollama natively (it refuses the desktop
// window's origin); in a browser the page asks it directly.

import { newId } from "@/data/common";
import { isDesktop } from "@/lib/desktop";
import type { ReplyRequest } from "../types";
import { apiError, lines } from "./sse";

export const OLLAMA_URL = "http://127.0.0.1:11434";

const address = (url?: string) => (url?.trim() || OLLAMA_URL).replace(/\/+$/, "");

async function ask(url: string, init: RequestInit) {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (e) {
    if (init.signal?.aborted) throw e;
    throw new Error("Ollama isn't running on this computer. Open the Ollama app, then try again.");
  }
  if (!res.ok) throw await apiError(res, "Ollama");
  return res;
}

export async function ollamaModels(url?: string): Promise<string[]> {
  if (isDesktop()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<string[]>("chat_ollama_models", { url: url || null });
  }
  const res = await ask(`${address(url)}/api/tags`, { signal: AbortSignal.timeout(8000) });
  const data = (await res.json()) as { models?: { name: string }[] };
  return (data.models ?? []).map((m) => m.name);
}

type Line = { error?: string; message?: { content?: string; thinking?: string } };

export async function ollamaReply(url: string | undefined, req: ReplyRequest) {
  let text = "";
  let thinking = "";
  let error = "";
  const onLine = (raw: string) => {
    let line: Line;
    try {
      line = JSON.parse(raw) as Line;
    } catch {
      return;
    }
    if (line.error) error = line.error;
    if (line.message?.thinking) req.on.thinking((thinking += line.message.thinking));
    if (line.message?.content) req.on.text((text += line.message.content));
  };
  const messages = [{ role: "system", content: req.system }, ...req.messages];

  if (isDesktop()) {
    const { Channel, invoke } = await import("@tauri-apps/api/core");
    if (req.signal.aborted) return;
    const runId = newId();
    const onEvent = new Channel<string>();
    onEvent.onmessage = onLine;
    const stop = () => void invoke("chat_stop", { runId }).catch(() => {});
    req.signal.addEventListener("abort", stop, { once: true });
    try {
      await invoke("chat_ollama_run", { args: { runId, url: url || null, model: req.model, messages }, onEvent });
    } finally {
      req.signal.removeEventListener("abort", stop);
    }
  } else {
    const res = await ask(`${address(url)}/api/chat`, {
      method: "POST",
      signal: req.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: req.model, messages, stream: true }),
    });
    if (res.body) for await (const line of lines(res.body)) onLine(line);
  }
  if (error) throw new Error(`Ollama: ${error}`);
}

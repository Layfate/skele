// OpenRouter and Grok speak the same "chat completions" protocol: server-sent events whose
// data is JSON, ending with [DONE].

import type { ReplyRequest } from "../types";

/** Splits a byte stream into lines, keeping a partial line until the rest arrives. */
export async function* lines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      rest += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const parts = rest.split(/\r?\n/);
      rest = parts.pop() ?? "";
      yield* parts;
      if (done) break;
    }
    if (rest) yield rest;
  } finally {
    reader.cancel().catch(() => {});
  }
}

/** The readable part of an API's error body, whatever shape it has. */
export async function apiError(res: Response, name: string): Promise<Error> {
  const raw = await res.text().catch(() => "");
  let detail = "";
  try {
    const data = JSON.parse(raw) as { error?: string | { message?: string }; message?: string };
    detail = (typeof data.error === "string" ? data.error : data.error?.message) ?? data.message ?? "";
  } catch {
    detail = raw.trim().slice(0, 200);
  }
  if (res.status === 401 || (res.status === 400 && /api key/i.test(detail))) return new Error(`${name} didn't accept your API key. Check it and connect again.`);
  if (res.status === 402) return new Error(`Your ${name} account is out of credits.`);
  if (res.status === 429) return new Error(`${name} is limiting requests right now. Wait a moment, then try again.${detail ? ` (${detail})` : ""}`);
  return new Error(detail ? `${name}: ${detail}` : `${name} answered with an error (HTTP ${res.status}).`);
}

export async function request(url: string, init: RequestInit, name: string): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (e) {
    if (init.signal?.aborted) throw e;
    throw new Error(`Couldn't reach ${name}. Check your internet connection.`);
  }
  if (!res.ok) throw await apiError(res, name);
  return res;
}

type Chunk = {
  error?: { message?: string };
  choices?: { delta?: { content?: string | null; reasoning?: string | null; reasoning_content?: string | null } }[];
};

export async function chatCompletions(name: string, base: string, key: string, req: ReplyRequest) {
  const res = await request(
    `${base}/chat/completions`,
    {
      method: "POST",
      signal: req.signal,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: req.model, stream: true, messages: [{ role: "system", content: req.system }, ...req.messages] }),
    },
    name,
  );
  if (!res.body) throw new Error(`${name} sent an empty reply.`);
  let text = "";
  let thinking = "";
  for await (const line of lines(res.body)) {
    if (!line.startsWith("data:")) continue; // comments keep the connection alive
    const data = line.slice(5).trim();
    if (data === "[DONE]") break;
    let chunk: Chunk;
    try {
      chunk = JSON.parse(data) as Chunk;
    } catch {
      continue;
    }
    // Providers can fail after the reply has started; the HTTP status is already 200 by then.
    if (chunk.error) throw new Error(`${name}: ${chunk.error.message ?? "the reply was interrupted."}`);
    const delta = chunk.choices?.[0]?.delta;
    const thought = delta?.reasoning_content ?? delta?.reasoning;
    if (thought) req.on.thinking((thinking += thought));
    if (delta?.content) req.on.text((text += delta.content));
  }
}

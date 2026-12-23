import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { appMeta, removeAiData, workspaceStore } from "@/data/registry";
import { createWorkspace } from "@/data/workspaces";
import { createPage } from "@/data/repo/pages";
import { markdownToDoc } from "@/features/import-export/markdown";
import { pageFromReply } from "@/features/chat/components/message";
import { buildMessages, pageBlock } from "@/features/chat/context";
import { connect, isGrokChatModel, pickModel } from "@/features/chat/providers";
import { claudeParser, codexParser, transcript } from "@/features/chat/providers/cli";
import { chatCompletions } from "@/features/chat/providers/sse";
import { retryReply, sendMessage, stopReply, useChatSession } from "@/features/chat/session";
import { deleteWorkspaceChats, getChat, listChats, updateChatSettings } from "@/features/chat/store";
import type { ReplyRequest } from "@/features/chat/types";

const handlers = () => {
  const got = { text: "", thinking: "" };
  return { got, on: { text: (t: string) => void (got.text = t), thinking: (t: string) => void (got.thinking = t) } };
};
const request = (on: ReplyRequest["on"], signal = new AbortController().signal): ReplyRequest => ({ model: "m", system: "s", messages: [{ role: "user", content: "hi" }], signal, on });

/** A streamed response, cut into the given pieces. */
const stream = (pieces: string[], status = 200) =>
  new Response(
    new ReadableStream({
      start(c) {
        for (const p of pieces) c.enqueue(new TextEncoder().encode(p));
        c.close();
      },
    }),
    { status },
  );
const say = (text: string) => stream([`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`, "data: [DONE]\n\n"]);

afterEach(() => vi.unstubAllGlobals());

describe("chat completions stream (OpenRouter, Grok)", () => {
  it("joins events split anywhere, and keeps reasoning apart from the answer", async () => {
    const { got, on } = handlers();
    vi.stubGlobal("fetch", async () =>
      stream([
        ': keep-alive\n\ndata: {"choices":[{"delta":{"reasoning_content":"hmm"}}]}\n\nda',
        'ta: {"choices":[{"delta":{"content":"Hel',
        'lo"}}]}\r\n\r\ndata: {"choices":[{"delta":{"content":" there"}}]}\n\ndata: [DONE]\n\n',
      ]),
    );
    await chatCompletions("Grok", "https://x", "k", request(on));
    expect(got).toEqual({ text: "Hello there", thinking: "hmm" });
  });

  it("reports an error that arrives in the middle of a reply", async () => {
    vi.stubGlobal("fetch", async () => stream(['data: {"choices":[{"delta":{"content":"a"}}]}\n\ndata: {"error":{"message":"overloaded"}}\n\n']));
    await expect(chatCompletions("Grok", "https://x", "k", request(handlers().on))).rejects.toThrow("Grok: overloaded");
  });

  it("explains a refused key and an empty balance", async () => {
    vi.stubGlobal("fetch", async () => stream(['{"error":{"message":"nope"}}'], 401));
    await expect(chatCompletions("OpenRouter", "https://x", "k", request(handlers().on))).rejects.toThrow(/didn't accept your API key/);
    vi.stubGlobal("fetch", async () => stream(["{}"], 402));
    await expect(chatCompletions("OpenRouter", "https://x", "k", request(handlers().on))).rejects.toThrow(/out of credits/);
  });
});

describe("Claude Code and Codex output", () => {
  it("reads Claude Code's text and failures", () => {
    const { got, on } = handlers();
    const p = claudeParser(on);
    p.line({ type: "system", tools: [] });
    for (const text of ["Hi", "!"]) p.line({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text } } });
    p.line({ type: "result", is_error: false, result: "Hi!" });
    expect(got.text).toBe("Hi!");
    p.line({ type: "result", is_error: true, result: "Usage limit reached" });
    expect(p.state.error).toBe("Usage limit reached");
  });

  it("reads Codex's items, and forgives an error it recovered from", () => {
    const { got, on } = handlers();
    const p = codexParser(on);
    p.line({ type: "error", message: "Reconnecting 1/5" });
    p.line({ type: "item.updated", item: { id: "1", type: "agent_message", text: "One" } });
    p.line({ type: "item.completed", item: { id: "1", type: "agent_message", text: "One." } });
    p.line({ type: "item.completed", item: { id: "2", type: "agent_message", text: "Two." } });
    p.line({ type: "turn.completed" });
    expect(got.text).toBe("One.\n\nTwo.");
    expect(p.state.error).toBe("");
  });

  it("puts earlier turns in front of the newest message", () => {
    expect(transcript([{ role: "user", content: "a" }])).toBe("a");
    const t = transcript([
      { role: "user", content: "a" },
      { role: "assistant", content: "b" },
      { role: "user", content: "c" },
    ]);
    expect(t).toMatch(/<user>\na\n<\/user>\n<assistant>\nb\n<\/assistant>/);
    expect(t.endsWith("c")).toBe(true);
  });
});

describe("providers", () => {
  it("only offers Grok's text models", () => {
    expect(["grok-4.7", "grok-2-image", "grok-imagine-video", "grok-voice"].filter(isGrokChatModel)).toEqual(["grok-4.7"]);
  });

  it("keeps the last model while it exists", () => {
    const models = ["a", "claude-opus-5-6", "b"].map((id) => ({ id, label: id }));
    expect(pickModel("claude", models, "b")).toBe("b");
    expect(pickModel("claude", models, "gone")).toBe("claude-opus-5-6");
    expect(pickModel("codex", models)).toBe("a");
    expect(pickModel("codex", [])).toBe("");
  });

  it("contacts nobody outside this computer until a key is added", async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url.startsWith("http://127.0.0.1:11434")) throw new TypeError("refused");
      throw new Error(`unexpected request to ${url}`);
    });
    vi.stubGlobal("fetch", fetch);
    const settings = { provider: null, models: {}, keys: {} };
    for (const id of ["claude", "codex", "openrouter", "ollama", "grok"] as const) expect((await connect(id, settings)).ready).toBe(false);
    expect(fetch.mock.calls.map((c) => c[0])).toEqual(["http://127.0.0.1:11434/api/tags"]);
  });
});

describe("what a model is sent", () => {
  it("sends a page once, with the newest message that shares it", async () => {
    const page = { id: "p", title: "Plan" };
    const sent = await buildMessages(
      "w",
      [
        { id: "1", role: "user", text: "first", pages: [page] },
        { id: "2", role: "assistant", text: "ok" },
        { id: "3", role: "user", text: "second", pages: [page] },
        { id: "4", role: "assistant", text: "", error: "failed" },
        { id: "5", role: "user", text: "third" },
      ],
      async () => "<page/>",
    );
    expect(sent).toEqual([
      { role: "user", content: "first" },
      { role: "assistant", content: "ok" },
      { role: "user", content: "<page/>\n\nsecond\n\nthird" },
    ]);
  });

  it("turns a page into Markdown without the hidden export copy", async () => {
    const ws = await createWorkspace({ name: "Chat", starter: false });
    const page = await createPage(workspaceStore(ws.id), { title: 'A "plan"', doc: markdownToDoc("## Goals\n\nShip it").doc });
    const block = await pageBlock(ws.id, page.id);
    expect(block).toBe("<page title=\"A 'plan'\">\n## Goals\n\nShip it\n</page>");
  });

  it("names a saved reply after its heading", () => {
    expect(pageFromReply("# Launch **plan**\n\nBody", "chat")).toEqual({ title: "Launch plan", body: "Body" });
    expect(pageFromReply("Just text", "chat")).toEqual({ title: "chat", body: "Just text" });
  });
});

describe("chats", () => {
  const target = { provider: "openrouter" as const, model: "m" };
  const setup = async () => {
    await updateChatSettings((s) => ({ ...s, keys: { openrouter: "k" } }));
    return { qc: new QueryClient(), workspaceId: crypto.randomUUID() };
  };
  const only = async (ws: string) => (await getChat((await listChats(ws))[0].id))!;

  it("saves the conversation, replaces a retried reply, and goes with its workspace", async () => {
    const { qc, workspaceId } = await setup();
    vi.stubGlobal("fetch", async () => stream(["{}"], 500));
    await sendMessage(qc, { workspaceId, text: "Hello\nthere", pages: [], ...target });
    let chat = await only(workspaceId);
    expect(chat.title).toBe("Hello");
    expect(chat.messages[1].error).toMatch(/HTTP 500/);

    vi.stubGlobal("fetch", async () => say("Hi!"));
    await retryReply(qc, chat.id, target);
    chat = await only(workspaceId);
    expect(chat.messages.map((m) => m.text)).toEqual(["Hello\nthere", "Hi!"]);
    expect(useChatSession.getState().live[chat.id]).toBeUndefined();

    await deleteWorkspaceChats(workspaceId);
    expect(await listChats(workspaceId)).toEqual([]);
    expect(await getChat(chat.id)).toBeNull();
  });

  it("keeps what was written when a reply is stopped", async () => {
    const { qc, workspaceId } = await setup();
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      return new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Half"}}]}\n\n'));
            init.signal!.addEventListener("abort", () => c.error(new DOMException("stopped", "AbortError")));
          },
        }),
      );
    });
    const sending = sendMessage(qc, { workspaceId, text: "Go", pages: [], ...target });
    await vi.waitFor(() => {
      const id = useChatSession.getState().open[workspaceId];
      expect(id && useChatSession.getState().live[id]?.text).toBe("Half");
    });
    stopReply(useChatSession.getState().open[workspaceId]!);
    await sending;
    expect((await only(workspaceId)).messages[1]).toMatchObject({ text: "Half", stopped: true });
    expect((await only(workspaceId)).messages[1].error).toBeUndefined();
  });

  it("stores nothing under the keys the 0.3.0 clean-up deletes", async () => {
    await setup();
    await removeAiData();
    expect((await appMeta.get<{ keys: unknown }>("chat:settings"))?.keys).toEqual({ openrouter: "k" });
  });
});

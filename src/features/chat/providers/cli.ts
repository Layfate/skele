// Claude Code and Codex, run by the desktop app (src-tauri/src/chat.rs) with the account each
// is already signed in to. Both print one JSON event per line; these parsers pick out the text.

import { newId } from "@/data/common";
import type { Model, ReplyHandlers, ReplyRequest } from "../types";

export type CliTool = "claude" | "codex";
export type CliStatus = { installed: boolean; signedIn: boolean };

type Json = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const obj = (v: unknown) => (v && typeof v === "object" ? (v as Json) : {});

const core = () => import("@tauri-apps/api/core");

export async function cliStatus(tool: CliTool): Promise<CliStatus> {
  return (await core()).invoke<CliStatus>("chat_cli_status", { tool });
}

export async function codexModels(): Promise<Model[]> {
  return (await core()).invoke<Model[]>("chat_codex_models");
}

export function claudeParser(on: ReplyHandlers) {
  const state = { text: "", thinking: "", error: "" };
  return {
    state,
    line(event: Json) {
      if (event.type === "stream_event") {
        const e = obj(event.event);
        const delta = e.type === "content_block_delta" ? obj(e.delta) : {};
        if (delta.type === "text_delta") on.text((state.text += str(delta.text)));
        if (delta.type === "thinking_delta" && delta.thinking) on.thinking((state.thinking += str(delta.thinking)));
      } else if (event.type === "result") {
        if (event.is_error) state.error = str(event.result) || "Claude Code couldn't finish this reply.";
        else if (!state.text && event.result) on.text((state.text = str(event.result)));
      }
    },
  };
}

export function codexParser(on: ReplyHandlers) {
  const state = { text: "", thinking: "", error: "" };
  // Codex sends whole items; an item can be sent again with more text.
  const parts = { agent_message: new Map<string, string>(), reasoning: new Map<string, string>() };
  const join = (m: Map<string, string>) => [...m.values()].filter(Boolean).join("\n\n");
  return {
    state,
    line(event: Json) {
      const type = str(event.type);
      if (type === "turn.failed") state.error = str(obj(event.error).message) || "Codex couldn't finish this reply.";
      else if (type === "error") state.error = str(event.message) || "Codex reported an error.";
      else if (type === "turn.completed") state.error = ""; // it recovered (a dropped connection, for example)
      else if (type.startsWith("item.")) {
        const item = obj(event.item);
        if (item.type === "agent_message") {
          parts.agent_message.set(str(item.id), str(item.text));
          on.text((state.text = join(parts.agent_message)));
        } else if (item.type === "reasoning") {
          parts.reasoning.set(str(item.id), str(item.text));
          on.thinking((state.thinking = join(parts.reasoning)));
        }
      }
    },
  };
}

/** The tools take one message, so earlier turns are written out in front of the newest one. */
export function transcript(messages: ReplyRequest["messages"]): string {
  const last = messages.at(-1)?.content ?? "";
  const earlier = messages.slice(0, -1);
  if (!earlier.length) return last;
  const turns = earlier.map((m) => `<${m.role}>\n${m.content}\n</${m.role}>`).join("\n");
  return `<conversation_so_far>\n${turns}\n</conversation_so_far>\n\nReply to this new message:\n\n${last}`;
}

/** The end of a tool's error output, without colour codes. */
const lastLines = (s: string) =>
  s
    .replace(/\x1b\[[0-9;]*m/g, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(-3)
    .join("\n");

export async function cliReply(tool: CliTool, req: ReplyRequest) {
  const { Channel, invoke } = await core();
  if (req.signal.aborted) return;
  const runId = newId();
  const parser = tool === "claude" ? claudeParser(req.on) : codexParser(req.on);
  const onEvent = new Channel<string>();
  onEvent.onmessage = (line) => {
    try {
      parser.line(JSON.parse(line) as Json);
    } catch {
      // A plain-text warning between events.
    }
  };
  const stop = () => void invoke("chat_stop", { runId }).catch(() => {});
  req.signal.addEventListener("abort", stop, { once: true });
  try {
    const result = await invoke<{ exitCode: number | null; stderr: string; stopped: boolean }>("chat_cli_run", {
      args: { runId, tool, model: req.model || null, system: req.system, prompt: transcript(req.messages) },
      onEvent,
    });
    if (result.stopped || req.signal.aborted) return;
    if (parser.state.error) throw new Error(parser.state.error);
    if (!parser.state.text) {
      const name = tool === "claude" ? "Claude Code" : "Codex";
      throw new Error(lastLines(result.stderr) || `${name} closed without answering (code ${result.exitCode ?? "unknown"}).`);
    }
  } finally {
    req.signal.removeEventListener("abort", stop);
  }
}

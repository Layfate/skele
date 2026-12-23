"use client";

import { useRouter } from "next/navigation";
import { memo, useState } from "react";
import { Check, Copy, FilePlus2, FileText, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { routes } from "@/lib/routes";
import { useCreatePage } from "@/features/pages/hooks";
import { useWorkspaceCtx } from "@/features/shell/workspace-context";
import { markdownToDoc } from "@/features/import-export/markdown";
import type { ChatMessage } from "../types";
import { Markdown } from "./markdown";

/** A page title for a reply: its own heading if it starts with one, else the chat's title. */
export function pageFromReply(text: string, fallback: string) {
  const heading = /^#{1,3}\s+(.+?)\s*#*\n+([\s\S]+)$/.exec(text.trim());
  return heading ? { title: heading[1].replace(/[*_`]/g, ""), body: heading[2] } : { title: fallback, body: text };
}

export const Message = memo(function Message({
  message: m,
  chatTitle,
  writing,
  onRetry,
}: {
  message: ChatMessage;
  chatTitle: string;
  writing?: boolean;
  onRetry?: () => void;
}) {
  if (m.role === "user") {
    return (
      <li className="flex flex-col items-end gap-1.5">
        {m.pages?.map((p) => (
          <span key={p.id} className="flex max-w-full items-center gap-1.5 text-xs text-muted-foreground">
            <FileText className="size-3.5 shrink-0" /> <span className="truncate">{p.title}</span>
          </span>
        ))}
        <p className="max-w-[88%] rounded-2xl rounded-br-md bg-brand-soft px-3.5 py-2 leading-relaxed break-words whitespace-pre-wrap">{m.text}</p>
      </li>
    );
  }
  return (
    <li className="group/reply">
      {m.thinking && (
        <details className="mb-2 text-muted-foreground">
          <summary className="cursor-pointer text-xs select-none hover:text-foreground">{writing && !m.text ? "Thinking…" : "How it thought about this"}</summary>
          <div className="mt-1.5 border-l-2 pl-3 text-xs leading-relaxed whitespace-pre-wrap">{m.thinking}</div>
        </details>
      )}
      {m.text ? <Markdown text={m.text} /> : writing && !m.thinking && <Waiting />}
      {m.error && (
        <p role="alert" className="mt-1 rounded-lg bg-destructive/10 px-3 py-2 break-words whitespace-pre-wrap">
          {m.error}
        </p>
      )}
      {m.stopped && <p className="mt-1 text-xs text-muted-foreground">You stopped this reply.</p>}
      {!writing && <Actions message={m} chatTitle={chatTitle} onRetry={onRetry} />}
    </li>
  );
});

function Waiting() {
  return (
    <span role="status" aria-label="Writing a reply" className="flex h-6 items-center gap-1">
      {[0, 1, 2].map((i) => (
        <span key={i} className="size-1.5 animate-pulse rounded-full bg-brand" style={{ animationDelay: `${i * 180}ms` }} />
      ))}
    </span>
  );
}

const action = "flex h-7 items-center gap-1.5 rounded-md px-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground";

function Actions({ message: m, chatTitle, onRetry }: { message: ChatMessage; chatTitle: string; onRetry?: () => void }) {
  const { workspaceId, canEdit } = useWorkspaceCtx();
  const router = useRouter();
  const create = useCreatePage(workspaceId);
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-1 -ml-1.5 flex gap-0.5">
      {m.text && (
        <button
          type="button"
          className={action}
          onClick={async () => {
            await navigator.clipboard.writeText(m.text);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied ? "Copied" : "Copy"}
        </button>
      )}
      {m.text && canEdit && (
        <button
          type="button"
          className={action}
          disabled={create.isPending}
          onClick={() => {
            const { title, body } = pageFromReply(m.text, chatTitle);
            create.mutate(
              { title, doc: markdownToDoc(body).doc, navigate: false },
              { onSuccess: (page) => toast.success("Saved as a page", { action: { label: "Open", onClick: () => router.push(routes.page(page.id)) } }) },
            );
          }}
        >
          <FilePlus2 className="size-3.5" /> Save as page
        </button>
      )}
      {onRetry && (
        <button type="button" className={action} onClick={onRetry}>
          <RotateCcw className="size-3.5" /> Try again
        </button>
      )}
    </div>
  );
}

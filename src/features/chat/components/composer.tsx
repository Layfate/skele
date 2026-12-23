"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUp, FileText, Plus, Square, X } from "lucide-react";
import { PageIcon } from "@/components/common";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { usePages } from "@/features/pages/hooks";
import { useWorkspaceCtx } from "@/features/shell/workspace-context";

export type SharedPage = { id: string; title: string };

export function Composer({
  pages,
  onPages,
  onSend,
  onStop,
  disabled,
  picker,
}: {
  pages: SharedPage[];
  onPages: (pages: SharedPage[]) => void;
  onSend: (text: string) => void;
  /** Set while a reply is being written. */
  onStop?: () => void;
  disabled?: boolean;
  picker: ReactNode;
}) {
  const [text, setText] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);

  // Grows with the message, up to a third of the window.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, window.innerHeight / 3)}px`;
  }, [text]);

  const send = () => {
    if (!text.trim() || disabled || onStop) return;
    onSend(text);
    setText("");
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
      className="rounded-2xl border bg-card p-1.5 transition-shadow focus-within:border-brand/60 focus-within:ring-3 focus-within:ring-brand/15"
    >
      {pages.length > 0 && (
        <ul aria-label="Shared with the chat" className="flex flex-wrap gap-1 px-1 pt-1">
          {pages.map((p) => (
            <li key={p.id} className="flex h-7 max-w-full items-center gap-1.5 rounded-lg bg-muted pr-1 pl-2 text-xs">
              <FileText className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">{p.title}</span>
              <button
                type="button"
                aria-label={`Don't share ${p.title}`}
                onClick={() => onPages(pages.filter((x) => x.id !== p.id))}
                className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <textarea
        ref={box}
        rows={1}
        value={text}
        aria-label="Message"
        placeholder="Ask anything"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // Enter also confirms a word while typing Japanese, Chinese or Korean.
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          send();
        }}
        className="block w-full resize-none bg-transparent px-2.5 py-2 leading-relaxed outline-none placeholder:text-muted-foreground scrollbar-thin"
      />
      <div className="flex items-center gap-1">
        <AddPage pages={pages} onAdd={(p) => onPages([...pages, p])} />
        <div className="flex min-w-0 flex-1">{picker}</div>
        {onStop ? (
          <button type="button" aria-label="Stop" title="Stop" onClick={onStop} className="flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground text-background">
            <Square className="size-3 fill-current" />
          </button>
        ) : (
          <button
            type="submit"
            aria-label="Send"
            title="Send"
            disabled={!text.trim() || disabled}
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand text-brand-foreground transition-opacity disabled:opacity-35"
          >
            <ArrowUp className="size-4" />
          </button>
        )}
      </div>
    </form>
  );
}

function AddPage({ pages, onAdd }: { pages: SharedPage[]; onAdd: (p: SharedPage) => void }) {
  const { workspaceId } = useWorkspaceCtx();
  const [open, setOpen] = useState(false);
  const all = usePages(workspaceId).data?.pages ?? [];
  const left = all.filter((p) => !pages.some((x) => x.id === p.id));
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Share a page"
          title="Share a page"
          className="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground aria-expanded:bg-accent"
        >
          <Plus className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-72 p-0">
        <Command>
          <CommandInput placeholder="Share a page with the chat" />
          <CommandList className="max-h-64">
            <CommandEmpty>No page with that name.</CommandEmpty>
            {left.map((p) => (
              <CommandItem
                key={p.id}
                value={`${p.title || "Untitled"} ${p.id}`}
                onSelect={() => {
                  onAdd({ id: p.id, title: p.title || "Untitled" });
                  setOpen(false);
                }}
              >
                <PageIcon icon={p.icon} kind={p.kind} className="size-4" />
                <span className="truncate">{p.title || "Untitled"}</span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

"use client";

import { useState } from "react";
import { Check, ChevronDown, Plus } from "lucide-react";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { useChooseModel, type useTarget } from "../hooks";
import { PROVIDERS } from "../providers";
import type { ProviderId } from "../types";
import { ProviderMark } from "./provider-mark";

/** Which provider and model answers next. Lists only what's ready to use. */
export function ModelPicker({ target, onConnect }: { target: ReturnType<typeof useTarget>; onConnect: () => void }) {
  const choose = useChooseModel();
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState<ProviderId | null>(null);
  const provider = shown ?? target.provider;
  if (!target.provider || !provider) return null;
  const models = target.connections[provider].data?.models ?? [];

  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (v) setShown(target.provider);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Model: ${PROVIDERS[target.provider].name} ${target.label}`}
          className="flex h-8 min-w-0 items-center gap-1.5 rounded-full px-2.5 text-muted-foreground hover:bg-accent hover:text-foreground aria-expanded:bg-accent"
        >
          <ProviderMark id={target.provider} />
          <span className="truncate">{target.label || PROVIDERS[target.provider].name}</span>
          <ChevronDown className="size-3.5 shrink-0" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-80 gap-0 p-0">
        <div role="tablist" aria-label="Providers" className="flex items-center gap-1 border-b p-1.5">
          {target.ready.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={id === provider}
              aria-label={PROVIDERS[id].name}
              title={PROVIDERS[id].name}
              onClick={() => setShown(id)}
              className={cn(
                "flex h-9 items-center gap-2 rounded-lg px-2.5 text-muted-foreground hover:bg-accent hover:text-foreground",
                id === provider && "bg-accent font-medium text-foreground",
              )}
            >
              <ProviderMark id={id} />
              {id === provider && PROVIDERS[id].name}
            </button>
          ))}
          <button
            type="button"
            aria-label="Connect another"
            title="Connect another"
            onClick={() => {
              setOpen(false);
              onConnect();
            }}
            className="ml-auto flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Plus className="size-4" />
          </button>
        </div>
        <Command key={provider} className="rounded-none">
          {models.length > 8 && <CommandInput placeholder="Find a model" />}
          <CommandList className="max-h-72">
            <CommandEmpty>No model with that name.</CommandEmpty>
            {models.map((m) => (
              <CommandItem
                key={m.id}
                value={`${m.label} ${m.id}`}
                onSelect={() => {
                  choose(provider, m.id);
                  setOpen(false);
                }}
              >
                <span className="min-w-0 flex-1 truncate">{m.label}</span>
                {provider === target.provider && m.id === target.model && <Check className="text-brand" />}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

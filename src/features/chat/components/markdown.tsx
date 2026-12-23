"use client";

import { memo, useState, type ComponentProps } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy } from "lucide-react";

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="my-3 overflow-hidden rounded-lg bg-muted">
      <div className="flex h-8 items-center justify-between pr-1 pl-3 text-xs text-muted-foreground">
        <span>{language}</span>
        <button
          type="button"
          aria-label="Copy code"
          onClick={async () => {
            await navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="flex size-7 items-center justify-center rounded-md hover:bg-accent hover:text-foreground"
        >
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        </button>
      </div>
      <pre className="overflow-x-auto px-3 pb-3 font-mono text-[13px] leading-relaxed scrollbar-thin">
        <code>{code}</code>
      </pre>
    </div>
  );
}

const components: Components = {
  p: (props) => <p className="my-2 first:mt-0 last:mb-0" {...props} />,
  a: ({ href, ...props }) => <a href={href} target="_blank" rel="noreferrer noopener" className="text-brand underline underline-offset-2" {...props} />,
  // A reply could otherwise load a remote image and leak what's in the chat through its address.
  img: ({ alt }) => <span className="text-muted-foreground">[image: {alt || "untitled"}]</span>,
  ul: (props) => <ul className="my-2 list-disc space-y-1 pl-5 marker:text-muted-foreground" {...props} />,
  ol: (props) => <ol className="my-2 list-decimal space-y-1 pl-5 marker:text-muted-foreground" {...props} />,
  h1: (props) => <h3 className="mt-4 mb-1.5 text-base font-semibold first:mt-0" {...props} />,
  h2: (props) => <h3 className="mt-4 mb-1.5 text-base font-semibold first:mt-0" {...props} />,
  h3: (props) => <h4 className="mt-3 mb-1 font-semibold first:mt-0" {...props} />,
  h4: (props) => <h4 className="mt-3 mb-1 font-semibold first:mt-0" {...props} />,
  blockquote: (props) => <blockquote className="my-2 border-l-2 pl-3 text-muted-foreground" {...props} />,
  hr: () => <hr className="my-4" />,
  table: (props) => (
    <div className="my-3 overflow-x-auto scrollbar-thin">
      <table className="w-full text-left" {...props} />
    </div>
  ),
  th: (props) => <th className="border-b px-2 py-1.5 font-medium" {...props} />,
  td: (props) => <td className="border-b px-2 py-1.5 align-top" {...props} />,
  pre: ({ children }) => <>{children}</>,
  code: ({ className, children }: ComponentProps<"code">) => {
    const text = String(children ?? "");
    const language = /language-([\w+-]+)/.exec(className ?? "")?.[1];
    if (language || text.includes("\n")) return <CodeBlock language={language ?? ""} code={text.replace(/\n$/, "")} />;
    return <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.88em]">{children}</code>;
  },
};

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="min-w-0 leading-relaxed break-words">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
});

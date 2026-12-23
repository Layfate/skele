"use client";

import { useRef } from "react";
import { cn } from "@/lib/utils";

/** Drag (or use the arrow keys) to change a side column's width. */
export function ResizeHandle({
  label,
  width,
  onWidth,
  onDragging,
  side,
}: {
  label: string;
  width: number;
  onWidth: (w: number) => void;
  onDragging?: (v: boolean) => void;
  /** Which edge of the column the handle sits on. */
  side: "left" | "right";
}) {
  const start = useRef<{ x: number; w: number } | null>(null);
  const direction = side === "right" ? 1 : -1;
  const end = () => {
    start.current = null;
    onDragging?.(false);
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") onWidth(width - 16 * direction);
        if (e.key === "ArrowRight") onWidth(width + 16 * direction);
      }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, w: width };
        onDragging?.(true);
      }}
      onPointerMove={(e) => {
        if (start.current) onWidth(start.current.w + (e.clientX - start.current.x) * direction);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      className={cn(
        "absolute inset-y-4 z-10 w-1.5 cursor-col-resize rounded-full transition-colors hover:bg-brand/40 focus-visible:bg-brand/50 focus-visible:outline-none",
        side === "right" ? "right-0" : "-left-1.5",
      )}
    />
  );
}

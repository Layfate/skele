"use client";

import { usePathname, useSearchParams } from "next/navigation";

/** The id of the page being shown, or null on every other screen. */
export function useOpenPageId(): string | null {
  const pathname = usePathname();
  const id = useSearchParams().get("id");
  return pathname.replace(/\/$/, "") === "/page" ? id : null;
}

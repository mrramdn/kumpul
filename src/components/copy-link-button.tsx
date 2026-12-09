"use client";

import { Check, Link2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useDictionary } from "./dictionary-provider";
import { buttonClass } from "./ui";

/** Menyalin tautan halaman rencana ini (tanpa parameter) ke papan klip. */
export function CopyLinkButton({ path }: { path: string }) {
  const t = useDictionary();
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`);
      setState("copied");
    } catch {
      setState("failed");
    }
    timer.current = setTimeout(() => setState("idle"), 3000);
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-3">
      <button type="button" onClick={copy} className={buttonClass("secondary", "small")}>
        {state === "copied" ? <Check aria-hidden className="size-4" /> : <Link2 aria-hidden className="size-4" />}
        {state === "copied" ? t.plan.linkCopied : t.plan.copyLink}
      </button>
      <span role="status" className="type-small text-muted-foreground">
        {state === "failed" ? t.plan.copyFailed : ""}
      </span>
    </span>
  );
}

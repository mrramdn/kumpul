"use client";

import { CalendarDays, ChevronDown, Plus, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useDictionary } from "./dictionary-provider";
import { buttonClass } from "./ui";

/** Menu "Buat": acara atau rencana. compact = hanya ikon plus (di header HP). */
export function CreateMenu({ compact = false }: { compact?: boolean }) {
  const t = useDictionary();
  const pathname = usePathname();
  const root = useRef<HTMLDivElement>(null);
  // Menyimpan pathname saat dibuka supaya menu menutup sendiri ketika halaman berpindah.
  const [openForPath, setOpenForPath] = useState<string | null>(null);
  const open = openForPath === pathname;

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !root.current?.contains(event.target as Node)) {
        setOpenForPath(null);
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const itemClass =
    "flex h-11 items-center gap-3 rounded-xl px-3 type-ui text-foreground transition-colors hover:bg-accent";

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t.nav.create}
        title={t.nav.create}
        onClick={() => setOpenForPath(open ? null : pathname)}
        className={
          compact
            ? "inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-colors hover:bg-primary-hover"
            : buttonClass("primary", "small")
        }
      >
        <Plus aria-hidden className="size-4" />
        {!compact && (
          <>
            <span>{t.nav.create}</span>
            <ChevronDown aria-hidden className="-mr-1 size-4" />
          </>
        )}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-40 mt-2 w-56 rounded-2xl border border-border bg-popover p-1.5 shadow-lg"
        >
          <Link role="menuitem" href="/acara/baru" className={itemClass}>
            <CalendarDays aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            {t.nav.createEvent}
          </Link>
          <Link role="menuitem" href="/rencana/baru" className={itemClass}>
            <Users aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            {t.nav.createPlan}
          </Link>
        </div>
      )}
    </div>
  );
}

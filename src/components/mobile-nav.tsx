"use client";

import {
  BookOpen,
  CalendarDays,
  Info,
  LogIn,
  LogOut,
  Menu,
  MessageSquareText,
  NotebookPen,
  Plus,
  Search,
  User,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Lang, Theme } from "@/i18n";
import { sendJson } from "@/lib/client-api";
import { initials } from "@/lib/format";
import { useDictionary } from "./dictionary-provider";
import { LangSwitch } from "./lang-switch";
import { ThemeSwitch } from "./theme-switch";
import { buttonClass, gutterClass } from "./ui";

type MobileNavProps = {
  lang: Lang;
  theme: Theme;
  user: { name: string } | null;
};

export function MobileNav({ lang, theme, user }: MobileNavProps) {
  const t = useDictionary();
  const pathname = usePathname();
  const router = useRouter();

  // Menyimpan pathname saat panel dibuka agar panel otomatis tertutup ketika navigasi berpindah halaman.
  const [openForPath, setOpenForPath] = useState<string | null>(null);
  const open = openForPath === pathname;

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpenForPath(null);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  function closePanel(restoreFocus = false) {
    setOpenForPath(null);
    if (restoreFocus) triggerRef.current?.focus();
  }

  function togglePanel() {
    setOpenForPath((current) => (current === pathname ? null : pathname));
  }

  async function handleLogout() {
    await sendJson("/api/session", "DELETE", undefined, t.error.network);
    setOpenForPath(null);
    router.push("/");
    router.refresh();
  }

  const links = [
    { href: "/", label: t.nav.events, icon: CalendarDays },
    { href: "/cari", label: t.nav.search, icon: Search },
    { href: "/tanya", label: t.nav.ask, icon: MessageSquareText },
    ...(user
      ? [
          { href: "/saya", label: t.nav.myEvents, icon: User },
          { href: "/catatan", label: t.nav.notes, icon: NotebookPen },
          { href: "/acara/baru", label: t.nav.create, icon: Plus },
        ]
      : []),
    { href: "/tentang", label: t.nav.about, icon: Info },
    { href: "/api/docs", label: t.nav.apiDocs, icon: BookOpen },
  ];

  return (
    <div className="flex items-center gap-2 lg:hidden">
      <Link
        href="/acara/baru"
        aria-label={t.nav.create}
        title={t.nav.create}
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-colors hover:bg-primary-hover"
      >
        <Plus aria-hidden className="size-4" />
      </Link>

      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls="mobile-nav-panel"
        aria-label={open ? t.nav.closeMenu : t.nav.openMenu}
        onClick={togglePanel}
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary text-foreground transition-colors hover:bg-input/60"
      >
        {open ? <X aria-hidden className="size-5" /> : <Menu aria-hidden className="size-5" />}
      </button>

      {open && (
        <div className="fixed inset-x-0 top-16 bottom-0 z-20">
          <div
            aria-hidden
            onClick={() => closePanel(false)}
            className="absolute inset-0 bg-foreground/20 backdrop-blur-[1px]"
          />
          <div
            ref={panelRef}
            id="mobile-nav-panel"
            tabIndex={-1}
            role="region"
            aria-label={t.nav.menu}
            className="relative max-h-[calc(100dvh-4rem)] overflow-y-auto border-b border-border bg-card shadow-lg focus:outline-none"
          >
            <div className={`${gutterClass} py-4`}>
              <nav aria-label={t.nav.navigation} className="flex flex-col gap-1">
                {links.map(({ href, label, icon: Icon }) => {
                  const active = pathname === href;
                  return (
                    <Link
                      key={href}
                      href={href}
                      aria-current={active ? "page" : undefined}
                      onClick={() => closePanel(false)}
                      className={`flex h-11 items-center gap-3 rounded-xl px-3 type-ui transition-colors ${
                        active ? "bg-secondary text-foreground" : "text-foreground hover:bg-accent"
                      }`}
                    >
                      <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                      <span>{label}</span>
                    </Link>
                  );
                })}
              </nav>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                <div className="flex items-center gap-2.5">
                  <span className="type-small text-muted-foreground">{t.nav.language}</span>
                  <LangSwitch lang={lang} />
                </div>
                <div className="flex items-center gap-2">
                  <span className="type-small text-muted-foreground">{t.nav.theme}</span>
                  <ThemeSwitch theme={theme} />
                </div>
              </div>

              <div className="mt-4 border-t border-border pt-4">
                {user ? (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <Link
                      href="/saya"
                      onClick={() => closePanel(false)}
                      className="flex min-w-0 items-center gap-2.5 rounded-full pr-2 hover:opacity-80"
                    >
                      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary type-caption">
                        {initials(user.name)}
                      </span>
                      <span className="truncate type-ui">{user.name}</span>
                    </Link>
                    <button type="button" onClick={handleLogout} className={buttonClass("secondary", "small")}>
                      <LogOut aria-hidden className="size-4" />
                      <span>{t.nav.logout}</span>
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5">
                    <Link
                      href="/masuk"
                      onClick={() => closePanel(false)}
                      className={buttonClass("secondary", "small", "w-full")}
                    >
                      <LogIn aria-hidden className="size-4" />
                      <span>{t.nav.login}</span>
                    </Link>
                    <Link
                      href="/daftar"
                      onClick={() => closePanel(false)}
                      className={buttonClass("primary", "small", "w-full")}
                    >
                      {t.nav.register}
                    </Link>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

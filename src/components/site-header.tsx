import Link from "next/link";
import type { Dictionary, Lang, Theme } from "@/i18n";
import { getCurrentUser } from "@/lib/auth";
import { initials } from "@/lib/format";
import { CreateMenu } from "./create-menu";
import { LangSwitch } from "./lang-switch";
import { LogoutButton } from "./logout-button";
import { MobileNav } from "./mobile-nav";
import { ThemeSwitch } from "./theme-switch";
import { buttonClass, gutterClass } from "./ui";

const navLinkClass =
  "inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-full px-3 type-ui text-foreground transition-colors hover:bg-accent";

export async function SiteHeader({ t, lang, theme }: { t: Dictionary; lang: Lang; theme: Theme }) {
  // Kalau database mati, header tetap tampil (sebagai belum masuk) supaya halaman error bisa muncul.
  const user = await getCurrentUser().catch(() => null);

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-card">
      <div className={`flex h-16 items-center gap-2 ${gutterClass}`}>
        <Link href="/" className="mr-auto shrink-0 rounded-full py-1 type-title">
          Kumpul
        </Link>

        <nav aria-label={t.nav.navigation} className="hidden items-center gap-0.5 xl:flex">
          <Link href="/" className={navLinkClass}>
            {t.nav.events}
          </Link>
          <Link href="/rencana" className={navLinkClass}>
            {t.nav.plans}
          </Link>
          <Link href="/cari" className={navLinkClass}>
            {t.nav.search}
          </Link>
          <Link href="/tanya" className={navLinkClass}>
            {t.nav.ask}
          </Link>
          {user && (
            <>
              <Link href="/saya" className={navLinkClass}>
                {t.nav.myEvents}
              </Link>
              <Link href="/catatan" className={navLinkClass}>
                {t.nav.notes}
              </Link>
            </>
          )}
          <Link href="/tentang" className={navLinkClass}>
            {t.nav.about}
          </Link>
        </nav>

        <div className="hidden items-center gap-1.5 xl:flex">
          <LangSwitch lang={lang} />
          <ThemeSwitch theme={theme} />
          {user ? (
            <>
              <CreateMenu />
              <Link
                href="/saya"
                title={`${t.nav.myEvents}: ${user.name}`}
                aria-label={t.nav.myEvents}
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary type-caption transition-colors hover:bg-input/60"
              >
                {initials(user.name)}
              </Link>
              <LogoutButton />
            </>
          ) : (
            <>
              <Link href="/masuk" className={buttonClass("ghost", "small")}>
                <span>{t.nav.login}</span>
              </Link>
              <Link href="/daftar" className={buttonClass("primary", "small")}>
                {t.nav.register}
              </Link>
            </>
          )}
        </div>

        <MobileNav lang={lang} theme={theme} user={user ? { name: user.name } : null} />
      </div>
    </header>
  );
}

import { CalendarDays, Layers, Lock, Search, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getDictionary } from "@/i18n";
import { FormMessage } from "@/components/field";
import { SearchResults } from "@/components/search-results";
import { buttonClass, cardClass, inputClass, pageClass } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { embedQuery } from "@/lib/embed";
import { searchDocuments, type SearchKind, type SearchResult } from "@/lib/search";
import { searchQuerySchema } from "@/lib/validation";

type JenisFilter = "semua" | "acara" | "catatan" | "rencana";

function parseJenis(raw: string | string[] | undefined, isLoggedIn: boolean): JenisFilter {
  const value = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (value === "acara") return "acara";
  if (value === "catatan" && isLoggedIn) return "catatan";
  if (value === "rencana" && isLoggedIn) return "rencana";
  return "semua";
}

function kindsForJenis(jenis: JenisFilter): SearchKind[] | undefined {
  if (jenis === "acara") return ["event"];
  if (jenis === "catatan") return ["note"];
  if (jenis === "rencana") return ["plan"];
  return undefined;
}

function buildSearchHref(q: string, jenis: JenisFilter) {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (jenis !== "semua") params.set("jenis", jenis);
  const queryString = params.toString();
  return queryString ? `/cari?${queryString}` : "/cari";
}

export async function generateMetadata({ searchParams }: PageProps<"/cari">): Promise<Metadata> {
  const [t, params] = await Promise.all([getDictionary(), searchParams]);
  const q = typeof params.q === "string" ? params.q.trim() : "";
  return {
    title: q ? `${t.search.title}: ${q.slice(0, 60)}` : t.search.title,
  };
}

const segmentClass =
  "inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 sm:px-4 type-ui text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:bg-card aria-[current=page]:text-foreground aria-[current=page]:shadow-sm";

const searchInputClass = `${inputClass.replace("mt-2", "").trim()} min-w-0 flex-1 pl-11 pr-4`;

export default async function SearchPage({ searchParams }: PageProps<"/cari">) {
  const [t, user, params] = await Promise.all([getDictionary(), getCurrentUser(), searchParams]);
  const rawQ = typeof params.q === "string" ? params.q : "";
  const trimmedQ = rawQ.trim();
  const jenis = parseJenis(params.jenis, user !== null);

  let validatedQ: string | null = null;
  let validationError: string | null = null;
  let result: SearchResult | null = null;

  if (trimmedQ !== "") {
    const parsed = searchQuerySchema(t).safeParse(rawQ);
    if (!parsed.success) {
      validationError = parsed.error.issues[0]?.message ?? t.errors.VALIDATION_ERROR;
    } else {
      validatedQ = parsed.data;
      // Embedding dibuat sebelum transaksi database dibuka.
      const embedding = await embedQuery(validatedQ);
      result = await searchDocuments(user?.id ?? null, {
        q: validatedQ,
        embedding,
        kinds: kindsForJenis(jenis),
      });
    }
  }

  const tabs: { key: JenisFilter; label: string; icon: "all" | "event" | "note" | "plan" }[] = [
    { key: "semua", label: t.search.filterAll, icon: "all" },
    { key: "acara", label: t.search.filterEvents, icon: "event" },
    ...(user
      ? [
          { key: "catatan" as const, label: t.search.filterNotes, icon: "note" as const },
          { key: "rencana" as const, label: t.search.filterPlans, icon: "plan" as const },
        ]
      : []),
  ];

  return (
    <div className={pageClass}>
      <div className="max-w-3xl">
        <h1 className="type-h1">{t.search.title}</h1>
        <p className="mt-1 type-small text-muted-foreground">{user ? t.search.subtitle : t.search.subtitleGuest}</p>

        <form method="GET" action="/cari" role="search" className="mt-6 flex items-center gap-2">
          {jenis !== "semua" && <input type="hidden" name="jenis" value={jenis} />}
          <div className="relative flex min-w-0 flex-1 items-center">
            <Search aria-hidden className="pointer-events-none absolute left-4 size-4 shrink-0 text-muted-foreground" />
            <label htmlFor="search-query" className="sr-only">
              {t.search.inputLabel}
            </label>
            <input
              id="search-query"
              name="q"
              type="search"
              defaultValue={rawQ}
              autoFocus={trimmedQ === ""}
              placeholder={user ? t.search.placeholder : t.search.placeholderGuest}
              aria-invalid={validationError ? true : undefined}
              className={`${searchInputClass} ${validationError ? "border-destructive" : "border-input"}`}
            />
          </div>
          <button type="submit" className={buttonClass("primary", "large", "px-5 sm:px-7")}>
            <Search aria-hidden className="size-4" />
            <span>{t.search.submit}</span>
          </button>
        </form>

        <nav
          aria-label={t.search.filterLabel}
          className="mt-4 inline-flex max-w-full flex-wrap items-center gap-1 rounded-2xl bg-secondary p-1 sm:rounded-full"
        >
          {tabs.map((tab) => (
            <Link
              key={tab.key}
              href={buildSearchHref(trimmedQ, tab.key)}
              aria-current={jenis === tab.key ? "page" : undefined}
              className={segmentClass}
            >
              {tab.icon === "all" && <Layers aria-hidden className="size-3.5 shrink-0" />}
              {tab.icon === "event" && <CalendarDays aria-hidden className="size-3.5 shrink-0" />}
              {tab.icon === "note" && <Lock aria-hidden className="size-3.5 shrink-0" />}
              {tab.icon === "plan" && <Users aria-hidden className="size-3.5 shrink-0" />}
              <span>{tab.label}</span>
            </Link>
          ))}
        </nav>

        {validationError && (
          <div className="mt-6">
            <FormMessage message={validationError} />
          </div>
        )}

        {trimmedQ === "" && (
          <section className={`${cardClass} mt-6 p-6 sm:p-7`}>
            <h2 className="type-title">{t.search.examplesTitle}</h2>
            <p className="mt-1 type-small text-muted-foreground">{t.search.examplesHint}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {t.search.examples.map((example) => (
                <Link
                  key={example}
                  href={buildSearchHref(example, jenis)}
                  className={buttonClass("secondary", "small")}
                >
                  <Search aria-hidden className="size-3.5 text-muted-foreground" />
                  <span>{example}</span>
                </Link>
              ))}
            </div>
          </section>
        )}

        {validatedQ !== null && result !== null && <SearchResults query={validatedQ} result={result} t={t} />}
      </div>
    </div>
  );
}

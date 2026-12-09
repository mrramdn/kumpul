import { CalendarDays, Compass, Lock, MapPin, MessageSquare, SearchX, TriangleAlert, Type, Users } from "lucide-react";
import Link from "next/link";
import { format } from "@/i18n/format";
import type { Dictionary } from "@/i18n/id";
import type { SearchHit, SearchMode, SearchResult } from "@/lib/search";
import { formatFullDate, formatTimeRange } from "@/lib/time";
import { HighlightedText } from "./highlighted-text";
import { buttonClass, cardClass } from "./ui";

function modeLabel(mode: SearchMode, t: Dictionary) {
  switch (mode) {
    case "hybrid":
      return t.search.modeHybrid;
    case "semantic":
      return t.search.modeSemantic;
    case "keyword":
      return t.search.modeKeyword;
  }
}

function eventDateLabel(hit: SearchHit, t: Dictionary) {
  if (!hit.startsAt) return null;
  const date = formatFullDate(hit.startsAt, t.locale);
  if (!hit.endsAt) return date;
  return `${date} · ${formatTimeRange(hit.startsAt, hit.endsAt, t.locale)}`;
}

function hitHref(hit: SearchHit) {
  if (hit.kind === "event") return `/acara/${hit.id}`;
  if (hit.kind === "plan") return `/rencana/${hit.id}`;
  return `/catatan?buka=${hit.id}`;
}

/** Daftar hasil pencarian lengkap dengan ringkasan mode, pemberitahuan fallback, dan keadaan kosong. */
export function SearchResults({ query, result, t }: { query: string; result: SearchResult; t: Dictionary }) {
  const countText = format(result.hits.length === 1 ? t.search.resultCountOne : t.search.resultCountMany, {
    count: result.hits.length,
  });
  const summaryText = format(t.search.summary, {
    count: countText,
    mode: modeLabel(result.mode, t),
  });

  return (
    <div className="mt-6 space-y-4">
      {result.mode === "keyword" && (
        <p
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-border bg-secondary px-4 py-3 type-small text-foreground"
        >
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>{t.search.keywordFallbackNotice}</span>
        </p>
      )}

      <p className="type-small text-muted-foreground">{summaryText}</p>

      {result.hits.length === 0 ? (
        <section className={`${cardClass} flex flex-col items-center gap-3 px-6 py-12 text-center`}>
          <SearchX aria-hidden className="size-6 text-muted-foreground" />
          <h2 className="type-title break-words">{format(t.search.emptyTitle, { query })}</h2>
          <p className="max-w-md type-small text-muted-foreground">{t.search.emptyHint}</p>
          <Link href={`/tanya?q=${encodeURIComponent(query)}`} className={buttonClass("primary", "small", "mt-2")}>
            <MessageSquare aria-hidden className="size-4" />
            {t.search.askTanya}
          </Link>
        </section>
      ) : (
        <ul className="space-y-3">
          {result.hits.map((hit) => {
            const isEvent = hit.kind === "event";
            const dateText = isEvent ? eventDateLabel(hit, t) : null;
            const snippet = hit.snippet.trim();

            return (
              <li key={`${hit.kind}-${hit.id}`}>
                <Link
                  href={hitHref(hit)}
                  className={`${cardClass} block p-5 transition-colors hover:border-input focus-visible:border-input sm:p-6`}
                >
                  <span
                    className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 type-caption ${
                      isEvent ? "bg-primary/10 text-primary" : "bg-secondary text-foreground"
                    }`}
                  >
                    {isEvent ? (
                      <CalendarDays aria-hidden className="size-3.5 shrink-0" />
                    ) : hit.kind === "plan" ? (
                      <Users aria-hidden className="size-3.5 shrink-0" />
                    ) : (
                      <Lock aria-hidden className="size-3.5 shrink-0" />
                    )}
                    {isEvent ? t.search.kindEvent : hit.kind === "plan" ? t.search.kindPlan : t.search.kindNote}
                  </span>

                  <h2 className="mt-3 type-title break-words text-foreground">{hit.title}</h2>

                  {snippet && (
                    <p className="mt-2 type-small break-words text-muted-foreground">
                      <HighlightedText text={snippet} />
                    </p>
                  )}

                  {isEvent && (dateText || hit.location) && (
                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 type-small text-muted-foreground">
                      {dateText && (
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          <CalendarDays aria-hidden className="size-4 shrink-0" />
                          <span className="break-words">{dateText}</span>
                        </span>
                      )}
                      {hit.location && (
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          <MapPin aria-hidden className="size-4 shrink-0" />
                          <span className="break-words">{hit.location}</span>
                        </span>
                      )}
                    </div>
                  )}

                  {hit.matchedBy.length > 0 && (
                    <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-border pt-3 type-caption text-muted-foreground">
                      <span>{t.search.matchedBy}</span>
                      {hit.matchedBy.includes("keyword") && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-0.5 text-foreground">
                          <Type aria-hidden className="size-3 shrink-0" />
                          {t.search.matchKeyword}
                        </span>
                      )}
                      {hit.matchedBy.includes("semantic") && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-0.5 text-foreground">
                          <Compass aria-hidden className="size-3 shrink-0" />
                          {t.search.matchSemantic}
                        </span>
                      )}
                    </div>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

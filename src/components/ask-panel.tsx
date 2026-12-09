"use client";

import {
  ArrowUpRight,
  BookOpenCheck,
  CalendarDays,
  Check,
  CheckCircle2,
  CircleAlert,
  CircleStop,
  Gauge,
  Info,
  LoaderCircle,
  Lock,
  MapPin,
  MessageSquareText,
  Search,
  SearchX,
  SendHorizontal,
  ShieldAlert,
  ShieldCheck,
  Square,
  TriangleAlert,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { format } from "@/i18n/format";
import { formatFullDate } from "@/lib/time";
import { useDictionary } from "./dictionary-provider";
import { buttonClass, cardClass, inputClass, textareaClass } from "./ui";

const MAX_QUESTION_LENGTH = 500;
const MAX_FALLBACK_QUERY = 200;
const MAX_FALLBACK_HITS = 5;

export type AskQuota = {
  remaining: number;
  limit: number;
};

type AskSourceItem = {
  n: number;
  kind: "event" | "note";
  id: string;
  title: string;
  startsAt: string | null;
  location: string | null;
};

type FallbackHit = {
  kind: "event" | "note";
  id: string;
  title: string;
  startsAt: string | null;
  location: string | null;
};

type AskStatus = "idle" | "searching" | "writing" | "done" | "refused" | "error" | "no-match" | "cancelled";

type AskPanelProps = {
  enabled: boolean;
  initialQuota: AskQuota;
  initialQuestion?: string;
};

function itemHref(kind: "event" | "note", id: string) {
  return kind === "event" ? `/acara/${id}` : `/catatan?buka=${id}`;
}

function formatEventDate(raw: string | null, locale: string) {
  if (!raw) return null;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return null;
  return formatFullDate(date, locale);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseSources(value: unknown): AskSourceItem[] {
  if (!Array.isArray(value)) return [];
  const list: AskSourceItem[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const kind = item.kind === "event" || item.kind === "note" ? item.kind : null;
    if (typeof item.n !== "number" || !kind || typeof item.id !== "string" || typeof item.title !== "string") continue;
    list.push({
      n: item.n,
      kind,
      id: item.id,
      title: item.title,
      startsAt: typeof item.startsAt === "string" ? item.startsAt : null,
      location: typeof item.location === "string" ? item.location : null,
    });
  }
  return list;
}

function parseFallbackHits(value: unknown): FallbackHit[] {
  if (!Array.isArray(value)) return [];
  const hits: FallbackHit[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const kind = item.kind === "event" || item.kind === "note" ? item.kind : null;
    if (!kind || typeof item.id !== "string" || typeof item.title !== "string") continue;
    hits.push({
      kind,
      id: item.id,
      title: item.title,
      startsAt: typeof item.startsAt === "string" ? item.startsAt : null,
      location: typeof item.location === "string" ? item.location : null,
    });
    if (hits.length === MAX_FALLBACK_HITS) break;
  }
  return hits;
}

/**
 * Panel utama halaman Tanya: form pertanyaan dengan streaming SSE, daftar sumber dengan sitasi,
 * hasil pencarian cadangan saat layanan sedang penuh/tidak tersedia, dan panel informasi di samping.
 */
export function AskPanel({ enabled, initialQuota, initialQuestion = "" }: AskPanelProps) {
  const t = useDictionary();
  const [question, setQuestion] = useState(initialQuestion);
  const [includeNotes, setIncludeNotes] = useState(false);
  const [quota, setQuota] = useState<AskQuota>(initialQuota);
  const [validationError, setValidationError] = useState<string | null>(null);

  const [submittedQuestion, setSubmittedQuestion] = useState("");
  const [status, setStatus] = useState<AskStatus>("idle");
  const [answer, setAnswer] = useState("");
  const [sources, setSources] = useState<AskSourceItem[]>([]);
  const [cited, setCited] = useState<number[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [refusalMessage, setRefusalMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fallbackHits, setFallbackHits] = useState<FallbackHit[] | null>(null);
  const [fallbackLoading, setFallbackLoading] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const streaming = status === "searching" || status === "writing";

  useEffect(() => {
    return () => {
      const controller = abortRef.current;
      abortRef.current = null;
      controller?.abort();
    };
  }, []);

  async function fetchFallbackSearch(query: string, controller: AbortController) {
    const searchQuery = query.slice(0, MAX_FALLBACK_QUERY).trim();
    if (!searchQuery) return;
    setFallbackLoading(true);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(searchQuery)}`, {
        signal: controller.signal,
      });
      if (!res.ok) return;
      const payload: unknown = await res.json().catch(() => null);
      if (abortRef.current !== controller) return;
      const hits = isRecord(payload) && isRecord(payload.data) ? parseFallbackHits(payload.data.hits) : [];
      setFallbackHits(hits);
    } catch {
      // Abaikan kegagalan pencarian cadangan; pesan error utama tetap ditampilkan.
    } finally {
      if (abortRef.current === controller) {
        setFallbackLoading(false);
      }
    }
  }

  async function submitQuestion() {
    if (streaming) return;
    const trimmed = question.trim();
    if (trimmed.length === 0) {
      setValidationError(format(t.validation.required, { label: t.fields.question }));
      textareaRef.current?.focus();
      return;
    }
    if (trimmed.length > MAX_QUESTION_LENGTH) {
      setValidationError(format(t.validation.max, { label: t.fields.question, max: MAX_QUESTION_LENGTH }));
      textareaRef.current?.focus();
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    // Pertanyaan baru menggantikan jawaban sebelumnya.
    setValidationError(null);
    setSubmittedQuestion(trimmed);
    setStatus("searching");
    setAnswer("");
    setSources([]);
    setCited([]);
    setTruncated(false);
    setRefusalMessage(null);
    setErrorMessage(null);
    setFallbackHits(null);
    setFallbackLoading(false);

    let noMatch = false;
    let terminal: "refused" | "error" | null = null;
    let receivedDone = false;

    const handleSseBlock = (block: string) => {
      let eventName = "";
      const dataLines: string[] = [];
      for (const line of block.split("\n")) {
        if (!line || line.startsWith(":")) continue;
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.startsWith("data: ") ? line.slice(6) : line.slice(5));
        }
      }
      if (!eventName || dataLines.length === 0) return;

      let parsed: unknown;
      try {
        parsed = JSON.parse(dataLines.join("\n"));
      } catch {
        return;
      }

      if (abortRef.current !== controller) return;

      switch (eventName) {
        case "sources": {
          const nextSources = parseSources(parsed);
          setSources(nextSources);
          if (nextSources.length === 0) {
            noMatch = true;
            setStatus("no-match");
          }
          break;
        }
        case "text": {
          if (isRecord(parsed) && typeof parsed.text === "string") {
            const delta = parsed.text;
            setAnswer((prev) => prev + delta);
            if (!noMatch && terminal === null) {
              setStatus("writing");
            }
          }
          break;
        }
        case "citation": {
          if (isRecord(parsed) && typeof parsed.n === "number") {
            const num = parsed.n;
            setCited((prev) => (prev.includes(num) ? prev : [...prev, num]));
          }
          break;
        }
        case "refusal": {
          terminal = "refused";
          const msg = isRecord(parsed) && typeof parsed.message === "string" ? parsed.message : t.ask.refused;
          setRefusalMessage(msg);
          setStatus("refused");
          break;
        }
        case "truncated": {
          setTruncated(true);
          break;
        }
        case "error": {
          terminal = "error";
          const msg = isRecord(parsed) && typeof parsed.message === "string" ? parsed.message : t.errors.AI_UNAVAILABLE;
          setErrorMessage(msg);
          setStatus("error");
          break;
        }
        case "done": {
          receivedDone = true;
          if (isRecord(parsed) && typeof parsed.remaining === "number" && typeof parsed.limit === "number") {
            setQuota({ remaining: parsed.remaining, limit: parsed.limit });
          }
          if (terminal !== null) break;
          setStatus(noMatch ? "no-match" : "done");
          break;
        }
      }
    };

    try {
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: trimmed, includeNotes }),
        signal: controller.signal,
      });

      if (abortRef.current !== controller) return;

      const contentType = response.headers.get("content-type") ?? "";
      if (contentType.includes("application/json") || !response.ok) {
        const payload: unknown = await response.json().catch(() => null);
        if (abortRef.current !== controller) return;

        const errObj = isRecord(payload) && isRecord(payload.error) ? payload.error : null;
        const code = errObj && typeof errObj.code === "string" ? errObj.code : null;
        // Tanpa amplop JSON (misalnya 429 dari pembatas laju di depan aplikasi): pesan menurut status.
        const message =
          errObj && typeof errObj.message === "string"
            ? errObj.message
            : response.status === 429
              ? t.errors.AI_BUSY
              : t.errors.INTERNAL_ERROR;
        const fieldQuestion =
          errObj && isRecord(errObj.fields) && typeof errObj.fields.question === "string"
            ? errObj.fields.question
            : null;

        if (response.status === 400 && code === "VALIDATION_ERROR") {
          setValidationError(fieldQuestion ?? message);
          setStatus("idle");
          return;
        }

        if (code === "AI_QUOTA_EXCEEDED") {
          setQuota((prev) => ({ ...prev, remaining: 0 }));
        }

        setErrorMessage(message);
        setStatus("error");

        if (response.status === 429 || response.status === 503) {
          await fetchFallbackSearch(trimmed, controller);
        }
        return;
      }

      if (!response.body) {
        setErrorMessage(t.error.network);
        setStatus("error");
        return;
      }

      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (value) {
          buffer += value.replace(/\r\n/g, "\n");
          let boundary = buffer.indexOf("\n\n");
          while (boundary !== -1) {
            handleSseBlock(buffer.slice(0, boundary));
            buffer = buffer.slice(boundary + 2);
            boundary = buffer.indexOf("\n\n");
          }
        }
        if (done) {
          if (buffer.trim()) handleSseBlock(buffer);
          break;
        }
      }

      if (abortRef.current === controller && !receivedDone && terminal === null && !noMatch) {
        setErrorMessage(t.error.network);
        setStatus("error");
      }
    } catch {
      if (abortRef.current !== controller) return;
      if (controller.signal.aborted) {
        setStatus("cancelled");
      } else {
        setErrorMessage(t.error.network);
        setStatus("error");
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitQuestion();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && !streaming) {
      event.preventDefault();
      void submitQuestion();
    }
  }

  function handleCancel() {
    abortRef.current?.abort();
    // Pertanyaan yang dibatalkan tetap memakai kuota, tetapi peristiwa "done" tidak sampai: baca ulang sisanya.
    void fetch("/api/ai/quota", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: unknown) => {
        const data = isRecord(payload) && isRecord(payload.data) ? payload.data : null;
        if (data && typeof data.remaining === "number" && typeof data.limit === "number") {
          setQuota({ remaining: data.remaining, limit: data.limit });
        }
      })
      .catch(() => {});
  }

  function applyExample(example: string) {
    setQuestion(example);
    setValidationError(null);
    textareaRef.current?.focus();
  }

  const quotaUsed = Math.max(quota.limit - quota.remaining, 0);
  const quotaStatus = quota.remaining === 0 ? "full" : quota.remaining <= 2 ? "few-left" : undefined;
  const quotaLine = format(t.ask.quotaRemaining, { remaining: quota.remaining, limit: quota.limit });
  const searchInputClass = `${inputClass.replace("mt-2", "").trim()} min-w-0 flex-1 pl-11 pr-4 border-input`;
  const searchFallbackHref = submittedQuestion
    ? `/cari?q=${encodeURIComponent(submittedQuestion.slice(0, MAX_FALLBACK_QUERY).trim())}`
    : "/cari";

  const steps = [
    {
      title: t.ask.stepSearchTitle,
      body: t.ask.stepSearchBody,
      icon: Search,
      tint: "bg-tint-sport-bg text-tint-sport-fg",
    },
    {
      title: t.ask.stepAnswerTitle,
      body: t.ask.stepAnswerBody,
      icon: MessageSquareText,
      tint: "bg-tint-music-bg text-tint-music-fg",
    },
    {
      title: t.ask.stepSourcesTitle,
      body: t.ask.stepSourcesBody,
      icon: BookOpenCheck,
      tint: "bg-tint-outdoor-bg text-tint-outdoor-fg",
    },
  ];

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 space-y-6">
        {!enabled ? (
          <section className="hero-surface rounded-2xl border border-border p-6 sm:p-7">
            <div className="flex items-start gap-3">
              <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-tint-learning-bg text-tint-learning-fg">
                <Info aria-hidden className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="type-title">{t.ask.disabledTitle}</h2>
                <p className="mt-1.5 type-small text-muted-foreground">{t.ask.disabledBody}</p>
              </div>
            </div>

            <form method="GET" action="/cari" role="search" className="mt-6 flex flex-col gap-2.5 sm:flex-row">
              <label htmlFor="tanya-fallback-search" className="sr-only">
                {t.search.inputLabel}
              </label>
              <div className="relative flex min-w-0 flex-1 items-center">
                <Search
                  aria-hidden
                  className="pointer-events-none absolute left-4 size-4 shrink-0 text-muted-foreground"
                />
                <input
                  id="tanya-fallback-search"
                  name="q"
                  type="search"
                  defaultValue={initialQuestion.slice(0, MAX_FALLBACK_QUERY)}
                  placeholder={t.search.placeholder}
                  className={searchInputClass}
                />
              </div>
              <button type="submit" className={buttonClass("primary", "large", "w-full sm:w-auto")}>
                <Search aria-hidden className="size-4" />
                <span>{t.ask.disabledSearchSubmit}</span>
              </button>
            </form>
          </section>
        ) : (
          <>
            <section className="hero-surface rounded-2xl border border-border p-5 sm:p-7">
              <form onSubmit={handleSubmit} noValidate className="space-y-4">
                <div>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <label htmlFor="ask-question" className="type-ui">
                      {t.ask.questionLabel}
                    </label>
                    <span className="type-caption text-muted-foreground tabular-nums">
                      {format(t.ask.charCount, { count: question.length, max: MAX_QUESTION_LENGTH })}
                    </span>
                  </div>
                  <textarea
                    ref={textareaRef}
                    id="ask-question"
                    name="question"
                    rows={4}
                    maxLength={MAX_QUESTION_LENGTH}
                    value={question}
                    onChange={(event) => {
                      setQuestion(event.target.value);
                      if (validationError) setValidationError(null);
                    }}
                    onKeyDown={handleKeyDown}
                    placeholder={t.ask.questionPlaceholder}
                    disabled={streaming}
                    aria-invalid={validationError ? true : undefined}
                    aria-describedby={validationError ? "ask-question-error" : "ask-privacy-note"}
                    className={`${textareaClass} min-h-28 resize-y ${
                      validationError ? "border-destructive" : "border-input"
                    }`}
                  />
                  {validationError && (
                    <p id="ask-question-error" role="alert" className="mt-2 flex items-start gap-1.5 type-small">
                      <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
                      <span>{validationError}</span>
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button type="submit" disabled={streaming} className={buttonClass("primary", "large")}>
                    {streaming ? (
                      <LoaderCircle aria-hidden className="size-4 animate-spin" />
                    ) : (
                      <SendHorizontal aria-hidden className="size-4" />
                    )}
                    <span>{streaming ? t.ask.submitting : t.ask.submit}</span>
                  </button>

                  {streaming && (
                    <button type="button" onClick={handleCancel} className={buttonClass("secondary", "large")}>
                      <Square aria-hidden className="size-3.5 fill-current" />
                      <span>{t.ask.cancel}</span>
                    </button>
                  )}

                  <p className="inline-flex items-center gap-1.5 type-caption text-muted-foreground tabular-nums sm:ml-auto">
                    {quota.remaining === 0 ? (
                      <TriangleAlert aria-hidden className="size-3.5 shrink-0 text-warning" />
                    ) : (
                      <Gauge aria-hidden className="size-3.5 shrink-0" />
                    )}
                    <span>{quotaLine}</span>
                  </p>
                </div>

                <div className="rounded-xl border border-border bg-card/80 p-4">
                  <label className="flex cursor-pointer items-start gap-3">
                    <input
                      type="checkbox"
                      checked={includeNotes}
                      onChange={(event) => setIncludeNotes(event.target.checked)}
                      disabled={streaming}
                      aria-describedby="ask-privacy-note"
                      className="raster-checkbox mt-0.5"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="inline-flex items-center gap-1.5 type-ui text-foreground">
                        <Lock aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                        <span>{t.ask.includeNotes}</span>
                      </span>
                      <span id="ask-privacy-note" className="mt-1 block type-small text-muted-foreground">
                        {t.ask.privacyNotice}
                      </span>
                    </span>
                  </label>
                </div>
              </form>

              <div className="mt-5 border-t border-border pt-4">
                <p className="type-caption text-muted-foreground">{t.ask.examplesTitle}</p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {t.ask.examples.map((example) => (
                    <button
                      key={example}
                      type="button"
                      disabled={streaming}
                      onClick={() => applyExample(example)}
                      className="inline-flex max-w-full items-center gap-2 rounded-2xl border border-border bg-card px-3.5 py-2 text-left type-small text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-40 sm:rounded-full"
                    >
                      <MessageSquareText aria-hidden className="size-3.5 shrink-0 text-primary" />
                      <span className="break-words">{example}</span>
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {status !== "idle" && (
              <section aria-live="polite" className={`${cardClass} space-y-5 p-5 sm:p-7`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="type-title">{t.ask.answerTitle}</h2>
                  <StatusPill status={status} />
                </div>

                {status === "searching" && answer.length === 0 && (
                  <div className="space-y-2.5" aria-busy>
                    <div className="h-4 w-11/12 animate-pulse rounded-full bg-secondary" />
                    <div className="h-4 w-4/5 animate-pulse rounded-full bg-secondary" />
                    <div className="h-4 w-2/3 animate-pulse rounded-full bg-secondary" />
                  </div>
                )}

                {status === "refused" && (
                  <div
                    role="status"
                    className="flex items-start gap-2.5 rounded-xl border border-border bg-tint-food-bg px-4 py-3.5 type-small text-tint-food-fg"
                  >
                    <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                    <p className="min-w-0 flex-1 break-words">{refusalMessage ?? t.ask.refused}</p>
                  </div>
                )}

                {status === "no-match" && (
                  <div className="space-y-4">
                    <div className="flex items-start gap-3 rounded-xl border border-border bg-secondary/60 px-4 py-3.5">
                      <SearchX aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
                      <p className="min-w-0 flex-1 type-body break-words whitespace-pre-line text-foreground">
                        {answer || t.ask.noMatch}
                      </p>
                    </div>
                    <div>
                      <Link href={searchFallbackHref} className={buttonClass("secondary", "small")}>
                        <Search aria-hidden className="size-4" />
                        <span>{t.ask.openInSearch}</span>
                      </Link>
                    </div>
                  </div>
                )}

                {status === "error" && (
                  <div className="space-y-4">
                    <div
                      role="alert"
                      className="flex items-start gap-2.5 rounded-xl border border-border bg-secondary px-4 py-3.5 type-small text-foreground"
                    >
                      <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
                      <p className="min-w-0 flex-1 break-words">{errorMessage ?? t.errors.INTERNAL_ERROR}</p>
                    </div>

                    {fallbackLoading && (
                      <p className="flex items-center gap-2 type-small text-muted-foreground">
                        <LoaderCircle aria-hidden className="size-4 animate-spin" />
                        <span>{t.ask.fallbackLoading}</span>
                      </p>
                    )}

                    {fallbackHits !== null && (
                      <div className="space-y-3 border-t border-border pt-4">
                        <p className="type-small text-muted-foreground">{t.ask.fallbackNotice}</p>
                        {fallbackHits.length === 0 ? (
                          <p className="type-small text-muted-foreground">{t.ask.fallbackEmpty}</p>
                        ) : (
                          <ul className="space-y-2.5">
                            {fallbackHits.map((hit) => {
                              const isEvent = hit.kind === "event";
                              const dateLabel = isEvent ? formatEventDate(hit.startsAt, t.locale) : null;
                              return (
                                <li key={`${hit.kind}-${hit.id}`}>
                                  <Link
                                    href={itemHref(hit.kind, hit.id)}
                                    className="block rounded-xl border border-border bg-card p-3.5 transition-colors hover:border-input focus-visible:border-input"
                                  >
                                    <div className="flex items-start justify-between gap-3">
                                      <div className="min-w-0 flex-1">
                                        <span
                                          className={`inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 type-caption ${
                                            isEvent ? "bg-primary/10 text-primary" : "bg-secondary text-foreground"
                                          }`}
                                        >
                                          {isEvent ? (
                                            <CalendarDays aria-hidden className="size-3 shrink-0" />
                                          ) : (
                                            <Lock aria-hidden className="size-3 shrink-0" />
                                          )}
                                          {isEvent ? t.search.kindEvent : t.search.kindNote}
                                        </span>
                                        <p className="mt-2 type-ui break-words text-foreground">{hit.title}</p>
                                        {isEvent && (dateLabel || hit.location) && (
                                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 type-caption text-muted-foreground">
                                            {dateLabel && (
                                              <span className="inline-flex min-w-0 items-center gap-1">
                                                <CalendarDays aria-hidden className="size-3.5 shrink-0" />
                                                <span className="break-words">{dateLabel}</span>
                                              </span>
                                            )}
                                            {hit.location && (
                                              <span className="inline-flex min-w-0 items-center gap-1">
                                                <MapPin aria-hidden className="size-3.5 shrink-0" />
                                                <span className="break-words">{hit.location}</span>
                                              </span>
                                            )}
                                          </div>
                                        )}
                                      </div>
                                      <ArrowUpRight
                                        aria-hidden
                                        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                                      />
                                    </div>
                                  </Link>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                        <div>
                          <Link href={searchFallbackHref} className={buttonClass("secondary", "small")}>
                            <Search aria-hidden className="size-4" />
                            <span>{t.ask.openInSearch}</span>
                          </Link>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {answer.length > 0 && status !== "no-match" && status !== "refused" && (
                  <p className="type-body break-words whitespace-pre-line text-foreground">{answer}</p>
                )}

                {truncated && (
                  <p
                    role="status"
                    className="flex items-start gap-2.5 rounded-xl border border-border bg-secondary px-4 py-3 type-small text-foreground"
                  >
                    <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
                    <span>{t.ask.truncatedNote}</span>
                  </p>
                )}

                {sources.length > 0 && (
                  <div className="border-t border-border pt-5">
                    <h3 className="type-ui text-foreground">{t.ask.sourcesTitle}</h3>
                    <ol className="mt-3 space-y-2.5">
                      {sources.map((source) => {
                        const isEvent = source.kind === "event";
                        const isCited = cited.includes(source.n);
                        const dateLabel = isEvent ? formatEventDate(source.startsAt, t.locale) : null;

                        return (
                          <li key={`${source.kind}-${source.id}`}>
                            <Link
                              href={itemHref(source.kind, source.id)}
                              className="flex items-start gap-3 rounded-xl border border-border bg-card p-3.5 transition-colors hover:border-input focus-visible:border-input"
                            >
                              <span
                                className={`mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full type-caption tabular-nums ${
                                  isCited ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"
                                }`}
                              >
                                {source.n}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 type-caption ${
                                      isEvent ? "bg-primary/10 text-primary" : "bg-secondary text-foreground"
                                    }`}
                                  >
                                    {isEvent ? (
                                      <CalendarDays aria-hidden className="size-3 shrink-0" />
                                    ) : (
                                      <Lock aria-hidden className="size-3 shrink-0" />
                                    )}
                                    {isEvent ? t.search.kindEvent : t.search.kindNote}
                                  </span>

                                  {isCited && (
                                    <span className="inline-flex h-6 items-center gap-1 rounded-full bg-tint-outdoor-bg px-2.5 type-caption text-tint-outdoor-fg">
                                      <Check aria-hidden className="size-3 shrink-0" />
                                      <span>{t.ask.cited}</span>
                                    </span>
                                  )}
                                </div>

                                <p className="mt-2 type-ui break-words text-foreground">{source.title}</p>

                                {isEvent && (dateLabel || source.location) && (
                                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 type-caption text-muted-foreground">
                                    {dateLabel && (
                                      <span className="inline-flex min-w-0 items-center gap-1">
                                        <CalendarDays aria-hidden className="size-3.5 shrink-0" />
                                        <span className="break-words">{dateLabel}</span>
                                      </span>
                                    )}
                                    {source.location && (
                                      <span className="inline-flex min-w-0 items-center gap-1">
                                        <MapPin aria-hidden className="size-3.5 shrink-0" />
                                        <span className="break-words">{source.location}</span>
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                              <ArrowUpRight aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                            </Link>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </div>

      <aside className="min-w-0 space-y-4">
        <section className={`${cardClass} p-5`}>
          <div className="flex items-center gap-2.5">
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-tint-learning-bg text-tint-learning-fg">
              <Gauge aria-hidden className="size-4" />
            </span>
            <h2 className="type-ui">{t.ask.quotaTitle}</h2>
          </div>

          {enabled ? (
            <div className="mt-3.5 space-y-2.5">
              <p className="flex items-start gap-2 type-small text-foreground tabular-nums">
                {quota.remaining === 0 && <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />}
                <span>{quotaLine}</span>
              </p>
              <progress
                value={quotaUsed}
                max={Math.max(quota.limit, 1)}
                data-status={quotaStatus}
                aria-label={quotaLine}
                className="capacity-bar"
              />
              <p className="type-caption text-muted-foreground">{t.ask.quotaResetHint}</p>
            </div>
          ) : (
            <p className="mt-3 type-small text-muted-foreground">{t.ask.quotaUnavailable}</p>
          )}
        </section>

        <section className={`${cardClass} p-5`}>
          <h2 className="type-ui">{t.ask.howItWorksTitle}</h2>
          <ol className="mt-4 space-y-4">
            {steps.map(({ title, body, icon: Icon, tint }) => (
              <li key={title} className="flex items-start gap-3">
                <span className={`inline-flex size-8 shrink-0 items-center justify-center rounded-xl ${tint}`}>
                  <Icon aria-hidden className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="type-ui text-foreground">{title}</p>
                  <p className="mt-0.5 type-small text-muted-foreground">{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className={`${cardClass} p-5`}>
          <div className="flex items-center gap-2.5">
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-tint-food-bg text-tint-food-fg">
              <ShieldCheck aria-hidden className="size-4" />
            </span>
            <h2 className="type-ui">{t.ask.privacyTitle}</h2>
          </div>
          <p className="mt-3 type-small text-muted-foreground">{t.ask.privacyNotice}</p>
          <Link
            href="/tentang"
            className="mt-3 inline-flex items-center gap-1 type-caption text-primary hover:underline"
          >
            <span>{t.ask.learnMoreAbout}</span>
            <ArrowUpRight aria-hidden className="size-3.5" />
          </Link>
        </section>
      </aside>
    </div>
  );
}

function StatusPill({ status }: { status: Exclude<AskStatus, "idle"> }) {
  const t = useDictionary();

  switch (status) {
    case "searching":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-tint-learning-bg px-3 py-1 type-caption text-tint-learning-fg">
          <LoaderCircle aria-hidden className="size-3.5 shrink-0 animate-spin" />
          <span>{t.ask.statusSearching}</span>
        </span>
      );
    case "writing":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-tint-learning-bg px-3 py-1 type-caption text-tint-learning-fg">
          <LoaderCircle aria-hidden className="size-3.5 shrink-0 animate-spin" />
          <span>{t.ask.statusWriting}</span>
        </span>
      );
    case "done":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-tint-outdoor-bg px-3 py-1 type-caption text-tint-outdoor-fg">
          <CheckCircle2 aria-hidden className="size-3.5 shrink-0" />
          <span>{t.ask.statusDone}</span>
        </span>
      );
    case "refused":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-tint-food-bg px-3 py-1 type-caption text-tint-food-fg">
          <ShieldAlert aria-hidden className="size-3.5 shrink-0" />
          <span>{t.ask.statusRefused}</span>
        </span>
      );
    case "no-match":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 type-caption text-foreground">
          <SearchX aria-hidden className="size-3.5 shrink-0" />
          <span>{t.ask.statusNoMatch}</span>
        </span>
      );
    case "error":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-tint-community-bg px-3 py-1 type-caption text-tint-community-fg">
          <CircleAlert aria-hidden className="size-3.5 shrink-0" />
          <span>{t.ask.statusError}</span>
        </span>
      );
    case "cancelled":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 type-caption text-muted-foreground">
          <CircleStop aria-hidden className="size-3.5 shrink-0" />
          <span>{t.ask.statusCancelled}</span>
        </span>
      );
  }
}

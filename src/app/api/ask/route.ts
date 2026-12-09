import { z } from "zod";
import { format } from "@/i18n/format";
import { askSources, buildAskRequest } from "@/lib/ai/ask";
import { AI_MODEL, aiClient } from "@/lib/ai/client";
import { requireUser } from "@/lib/auth";
import { embedQuery } from "@/lib/embed";
import { ApiError, handle, readJson } from "@/lib/http";
import { log } from "@/lib/log";
import { countAi, countAiTokens, observeAiFirstToken } from "@/lib/metrics";
import { consumeQuota, recordTokens, refundQuota, remainingQuota } from "@/lib/quota";
import { searchDocuments } from "@/lib/search";
import { formatFullDate } from "@/lib/time";

/**
 * Tanya: menjawab pertanyaan dari acara yang boleh dilihat penanya, dan catatan pribadinya hanya bila
 * includeNotes = true. Jawaban dikirim bertahap (Server-Sent Events): sources, text, citation, lalu done.
 * Error sebelum aliran dimulai berupa JSON biasa; sesudahnya berupa event error.
 */
export const POST = handle(async (request, _context, t) => {
  const user = await requireUser();
  const ai = aiClient();
  if (!ai) {
    countAi("ask", "unavailable");
    throw new ApiError(503, "AI_UNAVAILABLE");
  }
  const label = t.fields.question;
  const input = z
    .object({
      question: z
        .string({ error: format(t.validation.required, { label }) })
        .trim()
        .min(1, format(t.validation.required, { label }))
        .max(500, format(t.validation.max, { label, max: 500 })),
      includeNotes: z.boolean().default(false),
    })
    .parse(await readJson(request));

  const quota = await consumeQuota(user.id);
  if (quota.result !== "ok") {
    countAi("ask", "quota");
    throw new ApiError(429, quota.result === "user_limit" ? "AI_QUOTA_EXCEEDED" : "AI_BUSY");
  }

  // Semua kerja database selesai sebelum model dipanggil; selama jawaban ditulis tidak ada koneksi tertahan.
  let hits;
  try {
    const embedding = await embedQuery(input.question);
    ({ hits } = await searchDocuments(user.id, {
      q: input.question,
      embedding,
      kinds: input.includeNotes ? ["event", "note"] : ["event"],
      limit: 6,
      withBody: true,
    }));
  } catch (error) {
    await refundQuota(user.id, quota.day).catch(() => {});
    throw error;
  }
  // Pengguna sudah pergi selama pencarian (menutup tab atau membatalkan): model tidak dipanggil sama sekali.
  // Listener "abort" yang dipasang setelah sinyal batal tidak pernah terpanggil, jadi diperiksa di sini.
  if (request.signal.aborted) {
    countAi("ask", "aborted");
    await refundQuota(user.id, quota.day).catch(() => {});
    return new Response(null, { status: 499 });
  }
  const sources = askSources(hits);
  const encoder = new TextEncoder();
  const upstream = new AbortController();
  // AbortSignal.any juga menangani sinyal yang sudah batal saat digabungkan.
  const signal = AbortSignal.any([request.signal, upstream.signal]);

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          closed = true;
        }
      };
      const heartbeat = setInterval(() => {
        if (!closed) {
          try {
            controller.enqueue(encoder.encode(": tetap terhubung\n\n"));
          } catch {
            closed = true;
          }
        }
      }, 15_000);

      send("sources", sources);
      let outputStarted = false;
      let refund = false;
      let usage = { input: 0, output: 0 };
      let streamedChars = 0;
      let outcome: Parameters<typeof countAi>[1] = "ok";
      const startedAt = performance.now();
      try {
        if (signal.aborted) {
          refund = true;
          outcome = "aborted";
        } else if (hits.length === 0) {
          refund = true;
          outcome = "no_match";
          send("text", { text: t.ask.noMatch });
        } else {
          const today = formatFullDate(new Date(), t.locale);
          const stream = ai.messages.stream(buildAskRequest(input.question, hits, t.locale, today), {
            signal,
          });
          stream.on("streamEvent", (event) => {
            if (event.type === "message_start") usage.input = event.message.usage.input_tokens;
            // Jumlah token keluaran berjalan, supaya jawaban yang dibatalkan di tengah tetap tercatat biayanya.
            if (event.type === "message_delta") usage.output = event.usage.output_tokens;
          });
          stream.on("text", (text) => {
            if (!outputStarted) {
              outputStarted = true;
              observeAiFirstToken((performance.now() - startedAt) / 1000);
            }
            streamedChars += text.length;
            send("text", { text });
          });
          stream.on("citation", (citation) => {
            if (citation.type !== "search_result_location") return;
            const source = sources.find((s) => `${s.kind}:${s.id}` === citation.source);
            if (source) send("citation", { n: source.n });
          });
          const message = await stream.finalMessage();
          usage = { input: message.usage.input_tokens, output: message.usage.output_tokens };
          if (message.stop_reason === "refusal") {
            outcome = "refused";
            send("refusal", { message: t.ask.refused });
          } else if (message.stop_reason === "max_tokens") {
            outcome = "truncated";
            send("truncated", {});
          }
        }
      } catch (error) {
        const aborted = signal.aborted;
        outcome = aborted ? "aborted" : "error";
        // Gagal sebelum ada jawaban (bukan karena dibatalkan pengguna): kuota dikembalikan.
        if (!outputStarted && !aborted) refund = true;
        if (!aborted) {
          log("error", "jawaban AI gagal", { error: error instanceof Error ? error.message : String(error) });
          send("error", { message: t.errors.AI_UNAVAILABLE });
        }
      } finally {
        clearInterval(heartbeat);
        // Dibatalkan atau putus sebelum jumlah token akhir datang: perkiraan kasar (sekitar 4 karakter per token),
        // supaya biaya jawaban yang terpotong tidak tercatat nol.
        if (usage.output === 0 && streamedChars > 0) usage.output = Math.ceil(streamedChars / 4);
        countAi("ask", outcome);
        if (usage.input || usage.output) {
          countAiTokens(AI_MODEL, usage.input, usage.output);
          await recordTokens(user.id, "ask", AI_MODEL, usage.input, usage.output).catch(() => {});
        }
        if (refund) await refundQuota(user.id, quota.day).catch(() => {});
        const remaining = await remainingQuota(user.id).catch(() => null);
        send("done", { remaining: remaining?.remaining ?? null, limit: remaining?.limit ?? null });
        if (!closed) {
          closed = true;
          controller.close();
        }
      }
    },
    cancel() {
      upstream.abort();
    },
  });

  return new Response(body, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
});

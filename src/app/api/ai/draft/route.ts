import { aiClient, AI_MODEL } from "@/lib/ai/client";
import { buildDraftRequest, DRAFT_TIMEOUT_MS, parseDraft } from "@/lib/ai/draft";
import { requireUser } from "@/lib/auth";
import { ApiError, handle, json, readJson } from "@/lib/http";
import { log } from "@/lib/log";
import { countAi, countAiTokens } from "@/lib/metrics";
import { consumeQuota, recordTokens, refundQuota } from "@/lib/quota";
import { draftSchema } from "@/lib/validation";

/**
 * Menyusun draf deskripsi acara atau rencana dari judul dan poin singkat. Satu pemanggilan model; masuk
 * kuota harian yang sama dengan Tanya dan dikembalikan bila tidak ada draf yang bisa dipakai.
 * Isian divalidasi lebih dulu dari status AI, supaya pesan validasinya bisa diuji tanpa kunci API.
 */
export const POST = handle(async (request, _context, t) => {
  const user = await requireUser();
  const input = draftSchema(t).parse(await readJson(request));
  const ai = aiClient();
  if (!ai) {
    countAi("draft", "unavailable");
    throw new ApiError(503, "AI_UNAVAILABLE");
  }

  const quota = await consumeQuota(user.id);
  if (quota.result !== "ok") {
    countAi("draft", "quota");
    throw new ApiError(429, quota.result === "user_limit" ? "AI_QUOTA_EXCEEDED" : "AI_BUSY");
  }

  let message;
  try {
    // Tanpa percobaan ulang dan dengan batas 45 detik; pengguna yang menutup tab membatalkan pemanggilan.
    message = await ai.messages.create(buildDraftRequest(input, t.locale), {
      timeout: DRAFT_TIMEOUT_MS,
      maxRetries: 0,
      signal: request.signal,
    });
  } catch (error) {
    await refundQuota(user.id, quota.day).catch(() => {});
    if (request.signal.aborted) {
      countAi("draft", "aborted");
      return new Response(null, { status: 499 });
    }
    countAi("draft", "error");
    log("error", "draf AI gagal", { error: error instanceof Error ? error.message : String(error) });
    throw new ApiError(502, "AI_DRAFT_FAILED");
  }

  countAiTokens(AI_MODEL, message.usage.input_tokens, message.usage.output_tokens);
  await recordTokens(user.id, "draft", AI_MODEL, message.usage.input_tokens, message.usage.output_tokens).catch(
    () => {},
  );

  // stop_reason lebih dulu: isi pesan yang ditolak atau terpotong tidak dibaca.
  if (message.stop_reason === "refusal") {
    countAi("draft", "refused");
    await refundQuota(user.id, quota.day).catch(() => {});
    throw new ApiError(422, "AI_REFUSED");
  }
  const description = message.stop_reason === "end_turn" ? parseDraft(message) : null;
  if (description === null) {
    countAi("draft", message.stop_reason === "max_tokens" ? "truncated" : "error");
    await refundQuota(user.id, quota.day).catch(() => {});
    throw new ApiError(502, "AI_DRAFT_FAILED");
  }

  countAi("draft", "ok");
  return json({ description }, { headers: { "Cache-Control": "no-store" } });
});

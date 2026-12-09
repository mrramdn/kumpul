import { getCurrentUser } from "@/lib/auth";
import { embedQuery } from "@/lib/embed";
import { ApiError, handle, json } from "@/lib/http";
import { SEARCH_KINDS, SEARCH_MODES, searchDocuments, type SearchKind, type SearchMode } from "@/lib/search";
import { searchQuerySchema } from "@/lib/validation";

/**
 * Pencarian acara dan catatan milik sendiri. Tamu hanya menemukan acara.
 * ?q= (1-200 karakter), ?kind=event|note, ?mode=keyword|semantic|hybrid (bawaan hybrid),
 * ?min= ambang kemiripan 0-1 dan ?kw= bobot kata kunci 0-1 dalam fusi (keduanya untuk evaluasi). Jawaban menyebut mode yang benar-benar dipakai.
 */
export const GET = handle(async (request, _context, t) => {
  const params = new URL(request.url).searchParams;
  const q = searchQuerySchema(t).parse(params.get("q") ?? "");
  const kind = params.get("kind");
  if (kind && !SEARCH_KINDS.includes(kind as SearchKind)) throw new ApiError(400, "INVALID_SEARCH_KIND");
  const mode = params.get("mode") ?? "hybrid";
  if (!SEARCH_MODES.includes(mode as SearchMode)) throw new ApiError(400, "INVALID_SEARCH_MODE");
  const minParam = params.get("min");
  const min = minParam === null ? undefined : Number(minParam);
  if (min !== undefined && !(min >= 0 && min <= 1)) throw new ApiError(400, "VALIDATION_ERROR");
  const kwParam = params.get("kw");
  const keywordWeight = kwParam === null ? undefined : Number(kwParam);
  if (keywordWeight !== undefined && !(keywordWeight >= 0 && keywordWeight <= 1)) {
    throw new ApiError(400, "VALIDATION_ERROR");
  }

  const user = await getCurrentUser();
  // Embedding dibuat sebelum transaksi dibuka, supaya koneksi database tidak tertahan menunggu.
  const embedding = mode === "keyword" ? null : await embedQuery(q);
  const result = await searchDocuments(user?.id ?? null, {
    q,
    embedding,
    kinds: kind ? [kind as SearchKind] : undefined,
    mode: mode as SearchMode,
    min,
    keywordWeight,
  });
  return json(result, { headers: { "Cache-Control": "no-store" } });
});

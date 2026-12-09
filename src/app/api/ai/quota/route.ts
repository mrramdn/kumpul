import { aiEnabled } from "@/lib/ai/client";
import { requireUser } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { remainingQuota } from "@/lib/quota";

/** Sisa kuota pertanyaan AI hari ini untuk akun yang sedang masuk, dan apakah fitur AI aktif. */
export const GET = handle(async () => {
  const user = await requireUser();
  return json(
    { enabled: aiEnabled(), ...(await remainingQuota(user.id)) },
    { headers: { "Cache-Control": "no-store" } },
  );
});

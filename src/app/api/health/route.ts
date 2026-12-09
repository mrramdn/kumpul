import { connection } from "next/server";
import { query } from "@/lib/db";
import { embedStatus } from "@/lib/embed";
import { handle } from "@/lib/http";
import { log } from "@/lib/log";

// Dipakai healthcheck Docker (setiap 10 detik) dan indikator status di footer.
// 200 kalau web dan database sehat, 503 kalau database tidak bisa dihubungi.
export const GET = handle(
  async () => {
    await connection();
    const startedAt = performance.now();
    const base = {
      environment: process.env.APP_ENV ?? "local",
      uptimeSeconds: Math.round(process.uptime()),
      time: new Date().toISOString(),
    };
    let role: { current_user: string; unsafe: boolean } | undefined;
    try {
      // Web harus terhubung sebagai role terbatas. Superuser atau BYPASSRLS akan melewati RLS,
      // jadi deploy seperti itu sengaja dibuat tidak sehat.
      [role] = await query<{ current_user: string; unsafe: boolean }>(
        "SELECT current_user, rolsuper OR rolbypassrls AS unsafe FROM pg_roles WHERE rolname = current_user",
      );
    } catch (error) {
      log("warn", "health check: database tidak bisa dihubungi", {
        error: error instanceof Error ? error.message : String(error),
      });
      return Response.json(
        { status: "error", web: "up", database: "down", ...base },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    const databaseLatencyMs = Math.round((performance.now() - startedAt) * 10) / 10;
    if (!role || role.unsafe) {
      log("error", "health check: web terhubung dengan role yang melewati RLS", { role: role?.current_user });
      return Response.json(
        { status: "error", web: "up", database: "up", databaseRole: role?.current_user, roleSafe: false, ...base },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    // Informasi tambahan; tidak memengaruhi status: web tetap sehat tanpa embed atau AI.
    const embed = await embedStatus();
    return Response.json(
      {
        status: "ok",
        web: "up",
        database: "up",
        databaseLatencyMs,
        databaseRole: role.current_user,
        embedding: embed.status,
        embeddingBacklog: embed.backlog,
        ai: process.env.ANTHROPIC_API_KEY ? "on" : "off",
        ...base,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  },
  { quiet: true },
);

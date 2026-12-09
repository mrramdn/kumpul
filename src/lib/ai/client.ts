import Anthropic from "@anthropic-ai/sdk";

// Klien Claude API, hanya di server. Kunci API dibaca dari environment container web dan tidak pernah
// dikirim ke browser. Tanpa ANTHROPIC_API_KEY fitur AI mati dan aplikasi tetap berjalan.
// Dibuat hemat karena hanya untuk demo: model termurah, effort rendah, jawaban pendek.

export const AI_MODEL = process.env.AI_MODEL ?? "claude-haiku-5-5";

const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type AiEffort = (typeof EFFORTS)[number];
export const AI_EFFORT: AiEffort = EFFORTS.includes(process.env.AI_EFFORT as AiEffort)
  ? (process.env.AI_EFFORT as AiEffort)
  : "low";

let client: Anthropic | undefined;

export function aiEnabled() {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export function aiClient(): Anthropic | null {
  if (!aiEnabled()) return null;
  client ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 60_000, maxRetries: 1 });
  return client;
}

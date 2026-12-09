import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDictionary } from "@/i18n";
import { AskPanel } from "@/components/ask-panel";
import { pageClass } from "@/components/ui";
import { aiEnabled } from "@/lib/ai/client";
import { getCurrentUser } from "@/lib/auth";
import { remainingQuota } from "@/lib/quota";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.ask.title };
}

export default async function AskPage({ searchParams }: PageProps<"/tanya">) {
  const [t, user, params] = await Promise.all([getDictionary(), getCurrentUser(), searchParams]);
  if (!user) {
    const q = typeof params.q === "string" ? `?q=${encodeURIComponent(params.q)}` : "";
    redirect(`/masuk?lanjut=${encodeURIComponent(`/tanya${q}`)}`);
  }

  const enabled = aiEnabled();
  const quota = await remainingQuota(user.id);
  const initialQuestion = typeof params.q === "string" ? params.q.trim().slice(0, 500) : "";

  return (
    <div className={pageClass}>
      <div className="max-w-6xl">
        <h1 className="type-h1">{t.ask.title}</h1>
        <p className="mt-1 type-small text-muted-foreground">{t.ask.subtitle}</p>

        <AskPanel
          key={initialQuestion}
          enabled={enabled}
          initialQuota={{ remaining: quota.remaining, limit: quota.limit }}
          initialQuestion={initialQuestion}
        />
      </div>
    </div>
  );
}

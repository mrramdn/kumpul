import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDictionary } from "@/i18n";
import { PlanForm } from "@/components/plan-form";
import { pageClass } from "@/components/ui";
import { aiEnabled } from "@/lib/ai/client";
import { getCurrentUser } from "@/lib/auth";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.plan.createTitle };
}

export default async function NewPlanPage() {
  const [t, user] = await Promise.all([getDictionary(), getCurrentUser()]);
  if (!user) redirect("/masuk?lanjut=/rencana/baru");
  return (
    <div className={pageClass}>
      <h1 className="type-h1">{t.plan.createTitle}</h1>
      <p className="mt-1 mb-6 type-small text-muted-foreground">{t.plan.createSubtitle}</p>
      <div className="max-w-4xl">
        <PlanForm aiEnabled={aiEnabled()} />
      </div>
    </div>
  );
}

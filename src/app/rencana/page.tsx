import { Plus, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getDictionary } from "@/i18n";
import { PlanCard } from "@/components/plan-card";
import { buttonClass, cardClass, pageClass } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { listMyPlans, type PlanSummary } from "@/lib/plans";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.plan.title };
}

export default async function PlansPage() {
  const [t, user] = await Promise.all([getDictionary(), getCurrentUser()]);
  if (!user) redirect("/masuk?lanjut=/rencana");
  const plans = await listMyPlans(user.id);

  const section = (title: string, items: PlanSummary[]) =>
    items.length === 0 ? null : (
      <section>
        <h2 className="pt-8 pb-4 type-title">
          {title} <span className="type-small text-muted-foreground">({items.length})</span>
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {items.map((plan) => (
            <PlanCard key={plan.id} plan={plan} t={t} />
          ))}
        </div>
      </section>
    );

  return (
    <div className={pageClass}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
          <h1 className="type-h1">{t.plan.title}</h1>
          <p className="mt-1 type-small text-muted-foreground">{t.plan.subtitle}</p>
        </div>
        <Link href="/rencana/baru" className={buttonClass("primary", "small")}>
          <Plus aria-hidden className="size-4" />
          {t.plan.newPlan}
        </Link>
      </div>

      {plans.length === 0 ? (
        <div className={`${cardClass} mt-8 flex flex-col items-center gap-2 px-6 py-14 text-center`}>
          <Users aria-hidden className="size-6 text-muted-foreground" />
          <p className="type-ui">{t.plan.emptyTitle}</p>
          <p className="max-w-md type-small text-muted-foreground">{t.plan.emptyHint}</p>
          <Link href="/rencana/baru" className={buttonClass("primary", "small", "mt-3")}>
            <Plus aria-hidden className="size-4" />
            {t.plan.newPlan}
          </Link>
        </div>
      ) : (
        <>
          {section(
            t.plan.sectionOpen,
            plans.filter((plan) => plan.status === "open"),
          )}
          {section(
            t.plan.sectionFinal,
            plans.filter((plan) => plan.status === "final"),
          )}
        </>
      )}
    </div>
  );
}

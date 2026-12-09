import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getDictionary } from "@/i18n";
import { PlanForm } from "@/components/plan-form";
import { pageClass } from "@/components/ui";
import { aiEnabled } from "@/lib/ai/client";
import { getCurrentUser } from "@/lib/auth";
import { isUuid } from "@/lib/http";
import { getPlan } from "@/lib/plans";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.plan.editTitle };
}

// Hanya pembuat rencana. Yang belum masuk sudah diarahkan ke /masuk oleh src/proxy.ts; akun lain mendapat 404,
// sama seperti rencana yang tidak ada.
export default async function EditPlanPage({ params }: PageProps<"/rencana/[id]/ubah">) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(`/masuk?lanjut=/rencana/${id}/ubah`);
  const plan = isUuid(id) ? await getPlan(user.id, id.toLowerCase()) : null;
  if (!plan?.isOwner) notFound();
  const t = await getDictionary();

  return (
    <div className={pageClass}>
      <h1 className="type-h1">{t.plan.editTitle}</h1>
      <p className="mt-1 mb-6 type-small text-muted-foreground">{t.plan.editSubtitle}</p>
      <div className="max-w-4xl">
        <PlanForm
          planId={plan.id}
          aiEnabled={aiEnabled()}
          defaults={{ title: plan.title, description: plan.description }}
        />
      </div>
    </div>
  );
}

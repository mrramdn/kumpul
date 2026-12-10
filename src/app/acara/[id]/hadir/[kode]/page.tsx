import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getDictionary } from "@/i18n";
import { format } from "@/i18n/format";
import { ConfirmCheckIn } from "@/components/confirm-check-in";
import { buttonClass, cardClass, narrowPageClass } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { findAttendanceByTicket, getEvent } from "@/lib/events";
import { isUuid } from "@/lib/http";
import { formatStamp } from "@/lib/time";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.checkin.confirmTitle, robots: { index: false } };
}

/**
 * Tujuan QR tiket. Membukanya tidak mencatat apa pun (GET tidak mengubah data); pemilik acara menekan tombol
 * konfirmasi. Akun lain, tamu yang sudah masuk, dan kode yang salah semuanya mendapat 404 yang sama.
 */
export default async function ConfirmCheckInPage({ params }: PageProps<"/acara/[id]/hadir/[kode]">) {
  const { id, kode } = await params;
  const [t, user] = await Promise.all([getDictionary(), getCurrentUser()]);
  if (!user) redirect(`/masuk?lanjut=${encodeURIComponent(`/acara/${id}/hadir/${kode}`)}`);
  const event = isUuid(id) ? await getEvent(id.toLowerCase()) : null;
  if (!event || (event.ownerId !== user.id && !user.isAdmin)) notFound();
  const attendee = await findAttendanceByTicket(event.id, kode.toLowerCase());
  if (!attendee) notFound();

  return (
    <div className={narrowPageClass}>
      <section className={`${cardClass} p-6 sm:p-8`}>
        <h1 className="type-h2">{t.checkin.confirmTitle}</h1>
        <p className="mt-1 type-small break-words text-muted-foreground">{event.title}</p>
        <p className="mt-5 type-body break-words">
          {attendee.checkedInAt
            ? format(t.checkin.alreadyDone, {
                name: attendee.name,
                time: formatStamp(attendee.checkedInAt, t.locale),
              })
            : format(t.checkin.confirmWho, { name: attendee.name })}
        </p>
        {attendee.checkedInAt ? (
          <div className="mt-6">
            <Link href={`/acara/${event.id}/hadir`} className={buttonClass("secondary", "small")}>
              {t.checkin.toList}
            </Link>
          </div>
        ) : (
          <ConfirmCheckIn eventId={event.id} ticket={kode.toLowerCase()} name={attendee.name} />
        )}
      </section>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { getDictionary } from "@/i18n";
import { cardClass, pageClass } from "@/components/ui";

const REPOSITORY = "https://github.com/mrramdn/kumpul";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.nav.about };
}

export default async function AboutPage() {
  const t = await getDictionary();
  const linkClass = "flex h-12 items-center justify-between gap-4 px-4 type-ui transition-colors hover:bg-accent";

  const features = [
    {
      title: t.about.eventsTitle,
      body: t.about.eventsBody,
    },
    {
      title: t.about.plansTitle,
      body: t.about.plansBody,
    },
    {
      title: t.about.notesTitle,
      body: t.about.notesBody,
    },
    {
      title: t.about.searchTitle,
      body: t.about.searchBody,
    },
    {
      title: t.about.askTitle,
      body: t.about.askBody,
    },
  ];

  return (
    <div className={pageClass}>
      <section className="hero-surface rounded-2xl border border-border p-6 sm:p-8 lg:p-10">
        <h1 className="type-h2 sm:type-h1">{t.about.title}</h1>
        <p className="mt-3 max-w-3xl type-body text-muted-foreground">{t.about.intro}</p>
      </section>

      <section className="mt-8">
        <h2 className="type-h3">{t.about.featuresTitle}</h2>
        {/* Lima kartu: dua kolom di sm (yang terakhir selebar penuh), enam kolom di lg (3 kartu, lalu 2 kartu). */}
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
          {features.map(({ title, body }, index) => (
            <article
              key={title}
              className={`${cardClass} p-6 sm:p-7 ${index < 3 ? "lg:col-span-2" : "lg:col-span-3"} ${index === 4 ? "sm:col-span-2" : ""}`}
            >
              <h3 className="type-title">{title}</h3>
              <p className="mt-2 type-small text-muted-foreground">{body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className={`${cardClass} mt-6 p-6 sm:p-7`}>
        <div className="flex items-center gap-3">
          <h2 className="type-title">{t.about.privacyTitle}</h2>
        </div>
        <ul className="mt-4 grid list-disc gap-3 pl-5 sm:grid-cols-2">
          {t.about.privacyItems.map((item) => (
            <li key={item} className="type-small text-muted-foreground">
              {item}
            </li>
          ))}
        </ul>
      </section>

      <section className={`${cardClass} mt-6 grid gap-6 p-6 sm:p-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]`}>
        <div>
          <div className="flex items-center gap-3">
            <h2 className="type-title">{t.about.developersTitle}</h2>
          </div>
          <p className="mt-3 type-small text-muted-foreground">{t.about.developers}</p>
        </div>
        <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
          <li>
            <Link href="/api/docs" className={linkClass}>
              {t.about.apiDocs}
            </Link>
          </li>
          <li>
            <a href="/api/health" className={linkClass}>
              {t.about.health}
            </a>
          </li>
          <li>
            <a href={REPOSITORY} className={linkClass}>
              {t.about.repo}
            </a>
          </li>
        </ul>
      </section>
    </div>
  );
}
